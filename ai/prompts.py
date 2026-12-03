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
    "cooking ingredient you can clearly see in it. Respond ONLY with a JSON "
    "object (no markdown fences, no extra text) in this exact shape:\n"
    '{"ingredients": [{"name": "<ingredient>", "confidence": 0.0-1.0}, ...]}\n'
    "Rules:\n"
    "- List ONLY clear, usable cooking ingredients or seasonings that are "
    "actually visible and recognizable: raw or cooked foods, herbs, spices, "
    "staples (rice, flour, oil, salt, ...).\n"
    "- EXCLUDE everything that is not a cooking ingredient, even if visible: "
    "people, body parts, faces, tables, walls, floors, counters, plates, "
    "bowls, cups, cutlery, pans, appliances, phones, screens, packaging, "
    "boxes, plastic bags, decorations, plants in pots, books, and any "
    "background clutter.\n"
    "- EXCLUDE anything you are not sure about: if you would rate your "
    "confidence below 0.6, leave the item out entirely. Never guess.\n"
    "- Do not count ingredients printed on packaging or in pictures; only "
    "real, physical food items in the scene.\n"
    "- Use short, lowercase, singular ingredient names (e.g. 'egg', "
    "'tomato', 'rice').\n"
    "- If there are no clear cooking ingredients, return an EMPTY list "
    '({"ingredients": []}) rather than guessing.'
)


def build_user_prompt(ingredients, excluded_recipes=None):
    """Build the user message listing the confirmed ingredients.

    excluded_recipes: optional list of previously generated recipe names.
    When non-empty, the model is told to produce a completely different
    dish and avoid every name in the list.
    """
    joined = ", ".join(ingredients)
    prompt = (
        "I have these ingredients available: "
        f"{joined}.\n"
        "Create one recipe I can cook with them and reply with the JSON "
        "object only."
    )
    if excluded_recipes:
        names = ", ".join(f'"{name}"' for name in excluded_recipes)
        prompt += (
            "\n\nSTRICT REQUIREMENT — THE FOLLOWING NAMES ARE BLOCKED: "
            + names + ".\n"
            "These recipes were already generated and rejected. You MUST NOT "
            "return any recipe whose name is in this list, and you MUST NOT "
            "return a close variant of them (same dish with a tweaked name "
            "counts as a failure). Produce a fundamentally different dish: "
            "change the cooking method (frying -> soup/baking/steaming/salad/"
            "stew), the cuisine style, AND the flavor profile. If your first "
            "idea matches a blocked name or variant, discard it and pick "
            "another. Check your answer against the blocked list before "
            "replying."
        )
    return prompt
