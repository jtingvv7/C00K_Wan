"""
Backend configuration: upload folder, allowed file types, size limits.

All settings live here so routes and services can read them from
Flask's app config instead of hard-coding values.
"""

import os

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Uploaded ingredient images are saved here, grouped by upload_id.
# A folder keeps things simple; no database is needed for this workflow.
UPLOAD_FOLDER = os.path.join(BASE_DIR, "uploads")
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# File types accepted for ingredient photos
ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "gif", "webp"}

# Maximum total size of one upload request (16 MB)
MAX_CONTENT_LENGTH = 16 * 1024 * 1024
