"""
AI recipe generation via the OpenAI API.

Public entry point used by backend/services/recipe_service.py:
    from ai import generate_recipe
    recipe = generate_recipe(ingredients)

Contract: returns a dict with keys "name" (str), "instructions" (str),
"required_ingredients" (list[str]). Raises ValueError on malformed output.
Missing-ingredient comparison is done by the backend, not here.
"""

import json
import os

from dotenv import load_dotenv

from ai.ingredient_matcher import get_missing_ingredients
from ai.prompts import SYSTEM_PROMPT, build_user_prompt

# Load OPENAI_API_KEY from the project root .env (read-only usage here).
load_dotenv()

# The openai package (pinned 3.60.0 in requirements.txt) exposes OpenAI()
# lazily so importing this module never fails when the key is absent;
# generate_recipe raises a clear ValueError in that case instead.
_client = None


def _get_client():
    global _client
    if _client is None:
        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            raise ValueError(
                "OPENAI_API_KEY is not set. Add it to the project .env file."
            )
        from openai import OpenAI

        _client = OpenAI(api_key=api_key)
    return _client


def _parse_response(content):
    """Parse the model reply into the contract dict, raising ValueError on
    anything malformed so the backend turns it into HTTP 400."""
    text = content.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:]
        text = text.strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"AI returned invalid JSON: {exc}") from exc

    if not isinstance(data, dict):
        raise ValueError("AI response is not a JSON object.")

    name = data.get("name")
    instructions = data.get("instructions")
    required = data.get("required_ingredients")

    if not isinstance(name, str) or not name.strip():
        raise ValueError("AI recipe result is missing a valid 'name'.")
    if not isinstance(instructions, str) or not instructions.strip():
        raise ValueError("AI recipe result is missing valid 'instructions'.")
    if not isinstance(required, list) or not all(
        isinstance(item, str) and item.strip() for item in required
    ):
        raise ValueError(
            "AI recipe result has an invalid 'required_ingredients' list."
        )

    # The model sometimes emits literal backslash-n instead of real newlines
    # inside the JSON string; normalize so steps parse into a list later.
    instructions = instructions.replace("\\n", "\n")

    return {
        "name": name.strip(),
        "instructions": instructions.strip(),
        # Lowercase, stripped names so the backend's missing-ingredient
        # comparison matches reliably.
        "required_ingredients": [item.strip().lower() for item in required],
    }


def generate_recipe(ingredients, excluded_recipes=None):
    """Generate one recipe from the user's confirmed ingredient list.

    ingredients: iterable of str, e.g. ["eggs", "rice", "garlic"].
    excluded_recipes: optional list of previously generated recipe names.
    When provided (and non-empty), the model is instructed to generate a
    completely different dish and strictly avoid those names. Omitting it
    or passing an empty list keeps the original behavior.
    Raises ValueError on empty input, missing API key, or malformed AI output.
    """
    ingredients = [str(item).strip() for item in ingredients if str(item).strip()]
    if not ingredients:
        raise ValueError("Cannot generate a recipe without ingredients.")

    excluded = []
    if excluded_recipes:
        excluded = [str(name).strip().lower() for name in excluded_recipes
                    if str(name).strip()]

    client = _get_client()
    temperature = 0.6 if excluded else 0.8

    # When exclusions are given, check the returned name against them and
    # re-ask (up to 2 retries) if the model ignored the instruction.
    last_response = None
    for attempt in range(3 if excluded else 1):
        response = client.chat.completions.create(
            model=os.environ.get("OPENAI_MODEL", "gpt-4o-mini"),
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user",
                 "content": build_user_prompt(ingredients, excluded or None)},
            ],
            temperature=temperature,
        )
        last_response = response
        result = _parse_response(response.choices[0].message.content)
        if result["name"].strip().lower() not in excluded:
            return result

    # Model kept repeating an excluded name after retries — return the last
    # result anyway rather than failing the request.
    return result


def generate_recipe_with_missing(ingredients, excluded_recipes=None):
    """Generate one recipe and also compute which required ingredients the
    user is missing.

    Returns the generate_recipe dict plus a "missing_ingredients" key
    (sorted list[str]). Raises ValueError under the same conditions as
    generate_recipe.
    """
    recipe = generate_recipe(ingredients, excluded_recipes)
    recipe["missing_ingredients"] = get_missing_ingredients(
        ingredients, recipe["required_ingredients"]
    )
    return recipe
