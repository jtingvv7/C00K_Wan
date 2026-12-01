"""
AI package for C00K_Wan.

Exports generate_recipe so the backend can do:
    from ai import generate_recipe
"""

from ai.ingredient_matcher import (
    dedupe,
    get_missing_ingredients,
    normalize_ingredient,
)
from ai.ingredient_recognizer import recognize_ingredients
from ai.recipe_generator import generate_recipe, generate_recipe_with_missing

__all__ = [
    "generate_recipe",
    "generate_recipe_with_missing",
    "get_missing_ingredients",
    "normalize_ingredient",
    "dedupe",
    "recognize_ingredients",
]
