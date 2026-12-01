"""
REST endpoint for workflow steps 5-9:
recipe generation, missing-ingredient comparison, final results.
"""

from flask import Blueprint, jsonify, request

from backend.services import ingredient_service, recipe_service

recipe_bp = Blueprint("recipes", __name__, url_prefix="/api/recipes")


@recipe_bp.route("/generate", methods=["POST"])
def generate():
    """Steps 5-9: generate a recipe and return it with the missing ingredients.

    Accepts either:
      {"upload_id": "..."}      -> uses the confirmed ingredients from step 4
      {"ingredients": [...]}    -> uses an explicit ingredient list
    Optional in both cases:
      {"excluded_recipes": [...]} -> previously generated recipe names the
                                     AI should avoid (regenerate feature).
    """
    data = request.get_json(silent=True) or {}
    try:
        if data.get("upload_id"):
            ingredients = ingredient_service.get_confirmed_ingredients(data["upload_id"])
        else:
            ingredients = data.get("ingredients", [])
        excluded = data.get("excluded_recipes") or []
        if not isinstance(excluded, list):
            raise ValueError("'excluded_recipes' must be a list of recipe names.")
        return jsonify(recipe_service.generate_recipe(ingredients, excluded)), 200
    except KeyError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except NotImplementedError:
        return jsonify(
            {"error": "AI recipe generation is not implemented yet."}
        ), 501
