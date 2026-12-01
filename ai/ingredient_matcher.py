"""
Ingredient matching helpers: normalize names and compute missing ingredients.

Public entry points exported by ai/__init__.py:
    get_missing_ingredients(available_ingredients, required_ingredients)
        -> sorted list[str] of required ingredients the user lacks
    generate_recipe_with_missing(ingredients)
        -> recipe dict plus "missing_ingredients" key

Matching is case-insensitive, trims whitespace, strips quantity prefixes
("2 eggs" -> "egg") and collapses common singular/plural differences.
"""

import re

# Quantity/unit prefixes to ignore when matching, e.g. "2 cups of rice".
_QUANTITY_RE = re.compile(
    r"^\s*\d+(\.\d+)?\s*(cups?|tbsp|tablespoons?|tsp|teaspoons?|g|kg|ml|l|"
    r"oz|ounce[s]?|pound[s]?|lb[s]?|cloves?|slices?|pieces?|pcs?|packs?|"
    r"cans?|bottles?)?\s*(of\s+)?",
    re.IGNORECASE,
)


def normalize_ingredient(name):
    """Clean one ingredient name: lowercase, trimmed, quantity prefix
    stripped, and singularized where the plural form is predictable."""
    text = _QUANTITY_RE.sub("", str(name)).strip().lower()
    text = re.sub(r"\s+", " ", text)
    if text.endswith("ies") and len(text) > 4:
        return text[:-3] + "y"          # berries -> berry
    if text.endswith("oes") and len(text) > 4:
        return text[:-2]                # tomatoes -> tomato
    if text.endswith("ses") or text.endswith("shes") or text.endswith("ches"):
        return text[:-2]                # dishes -> dishe-free forms
    if text.endswith("s") and not text.endswith("ss") and len(text) > 3:
        return text[:-1]                # eggs -> egg
    return text


def dedupe(items):
    """Order-preserving, normalized de-duplication."""
    seen = set()
    result = []
    for item in items:
        norm = normalize_ingredient(item)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
    return result


def get_missing_ingredients(available_ingredients, required_ingredients):
    """Return the sorted, deduplicated required ingredients the user does
    not have. Comparison ignores case, whitespace, quantities, and common
    singular/plural differences."""
    available = {normalize_ingredient(item) for item in available_ingredients}
    available.discard("")
    missing = [
        name
        for name in dedupe(required_ingredients)
        if name not in available
    ]
    return sorted(missing)
