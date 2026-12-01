"""
Business logic for image upload, AI recognition, and confirmation.

Covers workflow steps 1-4:
  Step 1: save uploaded images
  Steps 2-3: call AI recognition, return the list
  Step 4: store the user-confirmed (edited) ingredient list

Storage is a plain in-memory dict keyed by upload_id. It resets when
the server restarts, which is acceptable for this workflow.
"""

import os
import uuid

from flask import current_app
from werkzeug.utils import secure_filename

# upload_id -> {"images": [{"original_name", "saved_path"}], "ingredients": [...]}
_SESSIONS = {}


def _is_allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in \
        current_app.config["ALLOWED_EXTENSIONS"]


def save_uploaded_images(files):
    """Step 1: validate and save uploaded images; returns upload_id + metadata.

    Raises ValueError on invalid input (routes turn this into HTTP 400).
    """
    if not files or all(f.filename == "" for f in files):
        raise ValueError("No image files were provided.")

    upload_id = uuid.uuid4().hex
    upload_dir = os.path.join(current_app.config["UPLOAD_FOLDER"], upload_id)
    os.makedirs(upload_dir, exist_ok=True)

    saved = []
    for file in files:
        if file.filename == "":
            continue
        if not _is_allowed_file(file.filename):
            raise ValueError(
                f"File '{file.filename}' has an unsupported type. Allowed: "
                + ", ".join(sorted(current_app.config["ALLOWED_EXTENSIONS"]))
            )
        filename = secure_filename(file.filename)
        path = os.path.join(upload_dir, filename)
        file.save(path)
        saved.append({"original_name": file.filename, "saved_path": path})

    if not saved:
        raise ValueError("No valid images were saved.")

    _SESSIONS[upload_id] = {"images": saved, "ingredients": []}
    return {"upload_id": upload_id, "images": saved}


def recognize_ingredients(upload_id):
    """Steps 2-3: call the AI recognizer and return the detected ingredients.

    Raises KeyError for an unknown upload_id (HTTP 404).
    Raises NotImplementedError until the AI team fills in their function (HTTP 501).
    """
    session = _SESSIONS.get(upload_id)
    if session is None:
        raise KeyError(f"Unknown upload_id '{upload_id}'. Upload images first.")

    image_paths = [img["saved_path"] for img in session["images"]]

    # --- AI INTEGRATION POINT -------------------------------------------
    # Contract: ai.recognize_ingredients(image_paths) -> list[str]
    # The AI developer implements this inside the ai/ package. Until then
    # the fallback below raises NotImplementedError (routes return HTTP 501).
    try:
        from ai import recognize_ingredients as ai_recognize
    except ImportError:
        def ai_recognize(image_paths):
            raise NotImplementedError(
                "ai.recognize_ingredients() is not implemented yet "
                "(waiting for the AI developer's implementation)."
            )
    ingredients = ai_recognize(image_paths)
    # ---------------------------------------------------------------------

    session["ingredients"] = ingredients
    return {"upload_id": upload_id, "ingredients": ingredients}


def confirm_ingredients(upload_id, ingredients):
    """Step 4: store the user-confirmed ingredient list (add/edit/remove done).

    Raises KeyError for an unknown upload_id, ValueError on bad data.
    """
    session = _SESSIONS.get(upload_id)
    if session is None:
        raise KeyError(f"Unknown upload_id '{upload_id}'.")

    if not isinstance(ingredients, list) or not ingredients:
        raise ValueError("'ingredients' must be a non-empty list of strings.")
    if not all(isinstance(i, str) and i.strip() for i in ingredients):
        raise ValueError("Every ingredient must be a non-empty string.")

    # Normalize: trim spaces, lowercase, remove duplicates
    confirmed = sorted({i.strip().lower() for i in ingredients})
    session["ingredients"] = confirmed
    return {"upload_id": upload_id, "confirmed_ingredients": confirmed}


def get_confirmed_ingredients(upload_id):
    """Step 5 helper: fetch the confirmed list for recipe generation."""
    session = _SESSIONS.get(upload_id)
    if session is None:
        raise KeyError(f"Unknown upload_id '{upload_id}'.")
    return session["ingredients"]
