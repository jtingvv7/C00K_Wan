"""
Prompt templates for AI recipe generation.

Kept separate from the client code so the wording can be tuned without
touching the API-call logic in recipe_generator.py.
"""

SYSTEM_PROMPT = (
    "You are a creative cooking assistant. Given a list of ingredients the "
    "user already has, invent exactly one recipe that can be made with them. "
    "Respond ONLY with a JSON object (no markdown fences, no extra text) in "
    "this exact shape:\n"
    '{"name": "<recipe name>", "instructions": "<step-by-step instructions>", '
    '"required_ingredients": ["<ingredient>", ...]}\n'
    "Rules:\n"
    "- required_ingredients must list every ingredient the recipe needs, "
    "including staples (salt, oil, water) and anything the user is missing.\n"
    "- Use short, lowercase, singular ingredient names (e.g. 'egg', 'garlic').\n"
    "- instructions should be numbered steps separated by newlines."
)


INGREDIENT_RECOGNITION_PROMPT = (
    "You are a kitchen vision assistant. Look at the photo and list every "
    "food ingredient you can clearly see in it. Respond ONLY with a JSON "
    "object (no markdown fences, no extra text) in this exact shape:\n"
    '{"ingredients": ["<ingredient>", ...]}\n'
    "Rules:\n"
    "- List only food ingredients that are actually visible; ignore "
    "packaging text, people, utensils, and background objects.\n"
    "- Use short, lowercase, singular ingredient names (e.g. 'egg', "
    "'tomato', 'rice').\n"
    "- If no food ingredients are visible, return an empty list."
)


def build_user_prompt(ingredients):
    """Build the user message listing the confirmed ingredients."""
    joined = ", ".join(ingredients)
    return (
        "I have these ingredients available: "
        f"{joined}.\n"
        "Create one recipe I can cook with them and reply with the JSON "
        "object only."
    )
