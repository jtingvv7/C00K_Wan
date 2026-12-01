"""
AI package for C00K_Wan.

Exports generate_recipe so the backend can do:
    from ai import generate_recipe
"""

from ai.ingredient_recognizer import recognize_ingredients
from ai.recipe_generator import generate_recipe

__all__ = ["generate_recipe", "recognize_ingredients"]
