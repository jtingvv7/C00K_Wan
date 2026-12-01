"""
REST endpoints for workflow steps 1-4:
upload images, run AI recognition, confirm ingredients.

Routes only handle HTTP: parse the request, call the matching service
function, and translate its errors into JSON error responses.
"""

from flask import Blueprint, jsonify, request

from backend.services import ingredient_service

ingredient_bp = Blueprint("ingredients", __name__, url_prefix="/api/ingredients")


@ingredient_bp.route("/upload", methods=["POST"])
def upload_images():
    """Step 1: upload one or more ingredient images (multipart form field 'images')."""
    try:
        files = request.files.getlist("images")
        result = ingredient_service.save_uploaded_images(files)
        return jsonify(result), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@ingredient_bp.route("/recognize", methods=["POST"])
def recognize():
    """Steps 2-3: run AI recognition and return the detected ingredient list."""
    data = request.get_json(silent=True) or {}
    upload_id = data.get("upload_id")
    if not upload_id:
        return jsonify({"error": "'upload_id' is required."}), 400
    try:
        return jsonify(ingredient_service.recognize_ingredients(upload_id)), 200
    except KeyError as exc:
        return jsonify({"error": str(exc)}), 404
    except NotImplementedError:
        return jsonify(
            {"error": "AI ingredient recognition is not implemented yet."}
        ), 501


@ingredient_bp.route("/confirm", methods=["POST"])
def confirm():
    """Step 4: receive the user-confirmed (edited) ingredient list.

    Body: {"upload_id": "...", "ingredients": ["tomato", "egg", ...]}
    """
    data = request.get_json(silent=True) or {}
    upload_id = data.get("upload_id")
    if not upload_id:
        return jsonify({"error": "'upload_id' is required."}), 400
    try:
        result = ingredient_service.confirm_ingredients(
            upload_id, data.get("ingredients", [])
        )
        return jsonify(result), 200
    except KeyError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
