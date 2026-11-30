"""
Business logic for recipe generation and missing-ingredient comparison.

Covers workflow steps 5-8:
  Steps 5-6: call AI recipe generation
  Step 7: compare required vs. available ingredients
  Step 8: build the missing ingredients list

The comparison is done here (backend responsibility, per the spec).
"""

# --- AI INTEGRATION POINT -----------------------------------------------
# Contract: ai.generate_recipe(ingredients) -> dict with keys
#   "name" (str), "instructions" (str), "required_ingredients" (list[str])
# The AI developer implements this inside the ai/ package. Until their
# module exists, the try/except below supplies a placeholder that raises
# NotImplementedError, so the backend still starts and returns HTTP 501.
try:
    from ai import generate_recipe as ai_generate_recipe
except ImportError:
    def ai_generate_recipe(ingredients):
        raise NotImplementedError(
            "ai.generate_recipe() is not implemented yet "
            "(waiting for the AI developer's implementation)."
        )
# -------------------------------------------------------------------------


def _normalize(items):
    return {item.strip().lower() for item in items}


def generate_recipe(ingredients):
    """Generate one recipe and compute which ingredients are missing.

    Raises ValueError when the input is empty or the AI result is malformed
    (routes turn this into HTTP 400).
    Raises NotImplementedError until the AI function exists (HTTP 501).
    """
    if not ingredients:
        raise ValueError("Cannot generate a recipe without ingredients.")

    recipe = ai_generate_recipe(ingredients)

    # Validate the AI result so we fail early with a clear message
    for key in ("name", "instructions", "required_ingredients"):
        if key not in recipe:
            raise ValueError(
                f"AI recipe result is missing the required key '{key}'. "
                "Check the AI module implementation."
            )

    # Step 7: missing = required ingredients minus confirmed available ones
    available = _normalize(ingredients)
    required = _normalize(recipe.get("required_ingredients", []))
    missing = sorted(required - available)

    # Step 8: final result returned to the frontend (Step 9 displays it)
    return {
        "recipe": {
            "name": recipe["name"],
            "instructions": recipe["instructions"],
            "required_ingredients": sorted(required),
        },
        "available_ingredients": sorted(available),
        "missing_ingredients": missing,
    }
