"""
Flask application entry point for C00K_Wan.

Creates the app, loads configuration, and registers the route
blueprints. Run with:  python -m backend.app  (development server on
port 5000) or with gunicorn in production:

    gunicorn "backend.app:create_app()" --bind 0.0.0.0:$PORT
"""

import os

from flask import Flask, send_from_directory

from backend.config import ALLOWED_EXTENSIONS, MAX_CONTENT_LENGTH, UPLOAD_FOLDER
from backend.routes.accounts import account_bp
from backend.routes.dishes import dishes_bp
from backend.routes.ingredients import ingredient_bp
from backend.routes.recipes import recipe_bp

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")


def create_app():
    app = Flask(__name__)
    app.config["UPLOAD_FOLDER"] = UPLOAD_FOLDER
    app.config["ALLOWED_EXTENSIONS"] = ALLOWED_EXTENSIONS
    app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH

    app.register_blueprint(ingredient_bp)
    app.register_blueprint(recipe_bp)
    app.register_blueprint(account_bp)
    app.register_blueprint(dishes_bp)

    # Serve the frontend from the same origin so /api/* calls work
    # without a separate proxy server in production.
    @app.route("/")
    def index():
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.route("/<path:path>")
    def frontend_files(path):
        return send_from_directory(FRONTEND_DIR, path)

    return app


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    create_app().run(host="0.0.0.0", port=port, debug=True)
