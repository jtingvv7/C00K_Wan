"""
AI ingredient recognition from photos via the OpenAI vision API.

Public entry point exported by ai/__init__.py:
    from ai import recognize_ingredients
    ingredients = recognize_ingredients(image_input)

Contract: accepts a single image (file path str or raw bytes) or a list of
them; returns a list[str] of clean, lowercase ingredient names combined
from all provided images, de-duplicated.
Raises ValueError on missing API key, empty/invalid image, or malformed
AI output so the backend turns failures into HTTP 400.
"""

import base64
import json
import os

from dotenv import load_dotenv

from ai.prompts import INGREDIENT_RECOGNITION_PROMPT

# Load OPENAI_API_KEY from the project root .env (read-only usage here).
load_dotenv()

# Model precedence: OPENAI_VISION_MODEL, then OPENAI_MODEL, then default.
DEFAULT_VISION_MODEL = "gpt-4o-mini"

# Data URLs longer than this are rejected before hitting the API (10 MB
# of base64 text is already far more than any sensible photo).
_MAX_BASE64_CHARS = 10_000_000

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


def _to_data_url(image_input):
    """Convert a file path or raw bytes into a base64 image data URL."""
    if isinstance(image_input, (str, bytes)):
        is_path = isinstance(image_input, str) and os.path.exists(image_input)
    else:
        raise ValueError(
            "image_input must be a file path or raw image bytes, got "
            f"{type(image_input).__name__}."
        )

    if is_path:
        try:
            with open(image_input, "rb") as fh:
                data = fh.read()
        except OSError as exc:
            raise ValueError(f"Could not read image file: {exc}") from exc
    elif isinstance(image_input, str):
        raise ValueError(f"Image file not found: {image_input}")
    elif isinstance(image_input, (bytes, bytearray)) and image_input:
        data = bytes(image_input)
    else:
        raise ValueError("Image is empty or invalid.")

    if not data:
        raise ValueError("Image is empty or invalid.")

    encoded = base64.b64encode(data).decode("ascii")
    if len(encoded) > _MAX_BASE64_CHARS:
        raise ValueError("Image is too large to send to the vision model.")

    return f"data:image/jpeg;base64,{encoded}"


# Items at or above this confidence are considered real ingredients.
# Below it (or missing) the model's guess is treated as noise.
_MIN_CONFIDENCE = 0.6

# Common background/container/noise words that vision models blurt out
# even when told not to. Matched as whole names after normalization.
_NON_INGREDIENT_WORDS = {
    "table", "wall", "floor", "counter", "countertop", "hand", "hands",
    "finger", "fingers", "phone", "screen", "smartphone", "laptop",
    "plastic bag", "bag", "plate", "bowl", "cup", "mug", "glass",
    "cutlery", "fork", "knife", "spoon", "pan", "pot", "kettle",
    "napkin", "towel", "box", "packaging", "bottle cap", "person",
    "face", "people", "background", "shadow", "picture", "photo",
    "book", "newspaper", "plant", "flower", "vase", "decor",
    "decoration", "appliance", "sink", "faucet", "window", "door",
    "chair", "shelf", "cabinet", "napkin holder", "container",
    "tray", "lid", "straw", "wrapper", "can", "tin", "jar lid",
}


def _is_noise(name):
    """True when a recognized name is obvious background/container noise."""
    return name in _NON_INGREDIENT_WORDS


def _parse_response(content):
    """Parse the model reply into a clean list[str], raising ValueError on
    anything malformed so the backend turns it into HTTP 400.

    Accepts both the plain string shape (["egg", ...]) and the confidence
    shape ([{"name": "egg", "confidence": 0.9}, ...]); the returned list
    contains only names, so existing callers are unaffected.
    """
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

    if not isinstance(data, dict) or "ingredients" not in data:
        raise ValueError("AI response is missing the 'ingredients' key.")
    items = data["ingredients"]
    if not isinstance(items, list):
        raise ValueError("AI 'ingredients' value is not a list.")

    # Clean, lowercase, de-duplicated names, filtered for confidence and
    # obvious background/container noise so a cluttered photo can't sneak
    # 1-2 hallucinated items through to the confirm step.
    seen = set()
    ingredients = []
    for item in items:
        confidence = None
        if isinstance(item, dict):
            name = str(item.get("name", "")).strip().lower()
            try:
                confidence = float(item.get("confidence"))
            except (TypeError, ValueError):
                confidence = None
        elif isinstance(item, str):
            name = item.strip().lower()
        else:
            continue
        if not name or name in seen:
            continue
        if _is_noise(name):
            continue
        if confidence is not None and confidence < _MIN_CONFIDENCE:
            continue
        seen.add(name)
        ingredients.append(name)
    return ingredients


def recognize_ingredients(image_input):
    """Recognize visible food ingredients in one or more photos.

    image_input: a single file path (str) or raw image bytes, or a list
    of them (the backend sends a list of saved upload paths).
    Returns list[str] of combined, de-duplicated ingredient names.
    Raises ValueError on missing API key, empty/invalid image, or malformed
    AI output.
    """
    if isinstance(image_input, (list, tuple)):
        images = list(image_input)
        if not images:
            raise ValueError("Image is empty or invalid.")
    else:
        images = [image_input]

    combined = []
    for image in images:
        data_url = _to_data_url(image)
        client = _get_client()

        model = (
            os.environ.get("OPENAI_VISION_MODEL")
            or os.environ.get("OPENAI_MODEL")
            or DEFAULT_VISION_MODEL
        )
        try:
            response = client.chat.completions.create(
                model=model,
                messages=[
                    {"role": "user", "content": [
                        {"type": "text", "text": INGREDIENT_RECOGNITION_PROMPT},
                        {"type": "image_url", "image_url": {"url": data_url}},
                    ]},
                ],
                temperature=0.2,
            )
        except Exception as exc:
            from openai import BadRequestError

            if isinstance(exc, BadRequestError):
                # Usually means the bytes are not a decodable image.
                raise ValueError(
                    f"Image was rejected by the vision model: {exc}"
                ) from exc
            raise

        combined.extend(_parse_response(response.choices[0].message.content))

    # Preserve order but drop duplicates across the image set.
    return list(dict.fromkeys(combined))
