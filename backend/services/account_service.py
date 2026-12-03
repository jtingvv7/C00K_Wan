"""
Lightweight account service: SQLite-backed users + saved dishes.

Passwords are hashed with PBKDF2-HMAC-SHA256 (salted, stdlib only).
Sessions are opaque random tokens kept in memory; a restart logs everyone
out, which is acceptable for this workflow.

Public functions (called by routes/accounts.py and routes/dishes.py):
  register(username, password)   -> {"user_id", "username"}
  login(username, password)      -> {"token", "user_id", "username"}
  logout(token)                  -> None
  user_for_token(token)          -> user row dict or None
  save_dish(user_id, dish)       -> dish dict (with id, saved_date)
  list_dishes(user_id)           -> list[dish dict]
  delete_dish(user_id, dish_id)  -> None (KeyError if not found)
  merge_dishes(user_id, dishes)  -> number of dishes imported
"""

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "c00kwan.db")

# Token -> {"user_id", "created"} ; cleared when the backend restarts.
_SESSIONS = {}

_PBKDF2_ITERATIONS = 120_000


# --- password hashing ---------------------------------------------------

def _hash_password(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt), _PBKDF2_ITERATIONS
    ).hex()
    return salt, digest


def _verify_password(password, salt, expected_digest):
    _, digest = _hash_password(password, salt)
    return hmac.compare_digest(digest, expected_digest)


# --- database -----------------------------------------------------------

def _connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _init_db():
    conn = _connect()
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_salt TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dishes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id),
            name TEXT NOT NULL,
            instructions TEXT NOT NULL,
            required_ingredients TEXT NOT NULL,  -- JSON array
            photo TEXT,                          -- JPEG data URL or NULL
            note TEXT,                           -- optional user note
            saved_date REAL NOT NULL
        );
        """
    )
    conn.commit()
    conn.close()


def _migrate_db():
    """Add columns introduced after the first release (no-op if present)."""
    conn = _connect()
    cols = {row["name"] for row in
            conn.execute("PRAGMA table_info(dishes)").fetchall()}
    if "note" not in cols:
        conn.execute("ALTER TABLE dishes ADD COLUMN note TEXT")
        conn.commit()
    conn.close()


_init_db()
_migrate_db()


def _dish_row_to_dict(row):
    return {
        "id": row["id"],
        "name": row["name"],
        "instructions": row["instructions"],
        "required_ingredients": json.loads(row["required_ingredients"]),
        "photo": row["photo"],
        "note": row["note"],
        "saved_date": row["saved_date"],
    }


def _validate_credentials(username, password):
    if not isinstance(username, str) or not username.strip():
        raise ValueError("Username/email must be a non-empty string.")
    username = username.strip()
    if len(username) > 120:
        raise ValueError("Username/email is too long (max 120 characters).")
    if not isinstance(password, str) or len(password) < 6:
        raise ValueError("Password must be at least 6 characters long.")
    return username, password


# --- accounts -----------------------------------------------------------

def register(username, password):
    """Create a new account. Raises ValueError on bad input or duplicate."""
    username, password = _validate_credentials(username, password)
    salt, digest = _hash_password(password)
    conn = _connect()
    try:
        cur = conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, created_at) "
            "VALUES (?, ?, ?, ?)",
            (username, salt, digest, time.time()),
        )
        conn.commit()
        return {"user_id": cur.lastrowid, "username": username}
    except sqlite3.IntegrityError:
        raise ValueError(f"The account '{username}' already exists. Try signing in.")
    finally:
        conn.close()


def login(username, password):
    """Verify credentials and return a session token. Raises ValueError."""
    username, password = _validate_credentials(username, password)
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT id, password_salt, password_hash FROM users WHERE username = ?",
            (username,),
        ).fetchone()
    finally:
        conn.close()
    if row is None or not _verify_password(password, row["password_salt"],
                                           row["password_hash"]):
        raise ValueError("Incorrect username/email or password.")
    token = secrets.token_hex(32)
    _SESSIONS[token] = {"user_id": row["id"], "created": time.time()}
    return {"token": token, "user_id": row["id"], "username": username}


def logout(token):
    _SESSIONS.pop(token, None)


def user_for_token(token):
    """Return {'user_id', 'username'} for a valid token, else None."""
    session = _SESSIONS.get(token)
    if session is None:
        return None
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT id, username FROM users WHERE id = ?", (session["user_id"],)
        ).fetchone()
    finally:
        conn.close()
    if row is None:
        return None
    return {"user_id": row["id"], "username": row["username"]}


# --- saved dishes --------------------------------------------------------

def _validate_dish(dish):
    if not isinstance(dish, dict):
        raise ValueError("Dish payload must be an object.")
    name = str(dish.get("name", "")).strip()
    instructions = str(dish.get("instructions", "")).strip()
    if not name:
        raise ValueError("Dish is missing a name.")
    if not instructions:
        raise ValueError("Dish is missing instructions.")
    required = dish.get("required_ingredients", [])
    if not isinstance(required, list):
        raise ValueError("'required_ingredients' must be a list.")
    photo = dish.get("photo")
    if photo is not None and not (
        isinstance(photo, str) and photo.startswith("data:image/")
    ):
        raise ValueError("'photo' must be a JPEG data URL string or null.")
    if photo and len(photo) > 2_000_000:
        raise ValueError("Photo is too large (max ~2 MB after compression).")
    note = dish.get("note")
    if note is not None and not isinstance(note, str):
        raise ValueError("'note' must be a string.")
    note = (note or "").strip()[:500] or None
    return name, instructions, required, photo, note


def save_dish(user_id, dish):
    """Store one dish for the user; returns it with its new backend id."""
    name, instructions, required, photo, note = _validate_dish(dish)
    conn = _connect()
    try:
        cur = conn.execute(
            "INSERT INTO dishes (user_id, name, instructions, required_ingredients, "
            "photo, note, saved_date) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user_id, name, instructions,
             json.dumps(required), photo, note, time.time()),
        )
        conn.commit()
        return {
            "id": cur.lastrowid,
            "name": name,
            "instructions": instructions,
            "required_ingredients": required,
            "photo": photo,
            "note": note,
            "saved_date": time.time(),
        }
    finally:
        conn.close()


def list_dishes(user_id):
    conn = _connect()
    try:
        rows = conn.execute(
            "SELECT * FROM dishes WHERE user_id = ? ORDER BY saved_date DESC",
            (user_id,),
        ).fetchall()
        return [_dish_row_to_dict(row) for row in rows]
    finally:
        conn.close()


def delete_dish(user_id, dish_id):
    conn = _connect()
    try:
        cur = conn.execute(
            "DELETE FROM dishes WHERE user_id = ? AND id = ?",
            (user_id, dish_id),
        )
        conn.commit()
        if cur.rowcount == 0:
            raise KeyError(f"Dish {dish_id} not found for this account.")
    finally:
        conn.close()


def merge_dishes(user_id, dishes):
    """Import guest-mode dishes into the account, skipping duplicates
    (matched by name). Returns the number of dishes imported."""
    if not isinstance(dishes, list):
        raise ValueError("'dishes' must be a list of saved dish objects.")
    existing = {d["name"].strip().lower() for d in list_dishes(user_id)}
    imported = 0
    for dish in dishes:
        try:
            name, instructions, required, photo, note = _validate_dish(dish)
        except ValueError:
            continue  # skip malformed local entries, don't fail the merge
        if name.lower() in existing:
            continue
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO dishes (user_id, name, instructions, "
                "required_ingredients, photo, note, saved_date) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (user_id, name, instructions, json.dumps(required), photo,
                 note, dish.get("saved_date") or time.time()),
            )
            conn.commit()
            existing.add(name.lower())
            imported += 1
        finally:
            conn.close()
    return imported
