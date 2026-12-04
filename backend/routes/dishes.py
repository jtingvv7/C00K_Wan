"""
REST endpoints for saved dishes ("My Dishes") of a signed-in account.
Guest-mode dishes never touch the backend; they live in localStorage only.

GET  /api/dishes        -> {"dishes": [...]}   (token in JSON body)
POST /api/dishes        -> save a dish          (token + dish in JSON body)
DELETE /api/dishes/<id> -> remove a saved dish  (token in JSON body)

A single view function handles GET/POST so Flask's rule matching can't
route one method to the wrong handler.
"""

from flask import Blueprint, jsonify, request

from backend.services import account_service

dishes_bp = Blueprint("dishes", __name__, url_prefix="/api/dishes")


def _auth_user():
    """Resolve the signed-in user from the X-Auth-Token header (used by
    GET/DELETE, which cannot carry a fetch body) or the JSON body."""
    data = request.get_json(silent=True) or {}
    token = request.headers.get("X-Auth-Token") or data.get("token")
    return account_service.user_for_token(token)


@dishes_bp.route("", methods=["GET", "POST"])
@dishes_bp.route("/", methods=["GET", "POST"])
def dishes_collection():
    user = _auth_user()
    if user is None:
        return jsonify({"error": "Not signed in (invalid or expired token)."}), 401

    if request.method == "GET":
        return jsonify({"dishes": account_service.list_dishes(user["user_id"])}), 200

    # POST — save a dish
    data = request.get_json(silent=True) or {}
    if not isinstance(data.get("dish"), dict):
        return jsonify({"error": "'dish' must be an object."}), 400
    try:
        dish = account_service.save_dish(user["user_id"], data["dish"])
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(dish), 201


@dishes_bp.route("/<int:dish_id>", methods=["DELETE"])
def delete_dish(dish_id):
    """X-Auth-Token header (or {"token": ...} body) -> {"ok": true} or 404."""
    user = _auth_user()
    if user is None:
        return jsonify({"error": "Not signed in (invalid or expired token)."}), 401
    try:
        account_service.delete_dish(user["user_id"], dish_id)
    except KeyError as exc:
        return jsonify({"error": str(exc)}), 404
    return jsonify({"ok": True}), 200
