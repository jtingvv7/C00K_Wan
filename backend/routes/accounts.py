"""
REST endpoints for the optional account feature:
register, login, logout, token check, and guest-dish migration.
"""

from flask import Blueprint, jsonify, request

from backend.services import account_service

account_bp = Blueprint("accounts", __name__, url_prefix="/api/auth")


@account_bp.route("/register", methods=["POST"])
def register():
    """Body: {"username": "...", "password": "..."} -> account + token."""
    data = request.get_json(silent=True) or {}
    try:
        account = account_service.register(
            data.get("username"), data.get("password")
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    # Auto-login after registration.
    session = account_service.login(data.get("username"), data.get("password"))
    return jsonify({**account, "token": session["token"]}), 201


@account_bp.route("/login", methods=["POST"])
def login():
    """Body: {"username": "...", "password": "..."} -> token + user info."""
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(account_service.login(
            data.get("username"), data.get("password")
        )), 200
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@account_bp.route("/logout", methods=["POST"])
def logout():
    """Body: {"token": "..."} -> always 200 (idempotent)."""
    data = request.get_json(silent=True) or {}
    account_service.logout(data.get("token"))
    return jsonify({"ok": True}), 200


@account_bp.route("/me", methods=["POST"])
def me():
    """Body: {"token": "..."} -> {"user_id", "username"} or 401."""
    data = request.get_json(silent=True) or {}
    user = account_service.user_for_token(data.get("token"))
    if user is None:
        return jsonify({"error": "Not signed in (invalid or expired token)."}), 401
    return jsonify(user), 200


@account_bp.route("/merge_dishes", methods=["POST"])
def merge_dishes():
    """Migrate guest-mode dishes into the signed-in account.

    Body: {"token": "...", "dishes": [ {name, instructions,
            required_ingredients, photo?, saved_date?}, ... ]}
    -> {"imported": <count>}
    """
    data = request.get_json(silent=True) or {}
    user = account_service.user_for_token(data.get("token"))
    if user is None:
        return jsonify({"error": "Not signed in (invalid or expired token)."}), 401
    try:
        imported = account_service.merge_dishes(user["user_id"],
                                                data.get("dishes", []))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"imported": imported}), 200
