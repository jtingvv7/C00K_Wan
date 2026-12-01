"""
AI package for C00K_Wan.

Exports generate_recipe so the backend can do:
    from ai import generate_recipe
"""

from ai.recipe_generator import generate_recipe

__all__ = ["generate_recipe"]
