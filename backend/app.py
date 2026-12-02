"""
Flask application entry point for C00K_Wan.

Creates the app, loads configuration, and registers the route
blueprints. Run with:  python app.py  (development server on port 5000)
"""

from flask import Flask

from backend.config import ALLOWED_EXTENSIONS, MAX_CONTENT_LENGTH, UPLOAD_FOLDER
from backend.routes.accounts import account_bp
from backend.routes.dishes import dishes_bp
from backend.routes.ingredients import ingredient_bp
from backend.routes.recipes import recipe_bp


def create_app():
    app = Flask(__name__)
    app.config["UPLOAD_FOLDER"] = UPLOAD_FOLDER
    app.config["ALLOWED_EXTENSIONS"] = ALLOWED_EXTENSIONS
    app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH

    app.register_blueprint(ingredient_bp)
    app.register_blueprint(recipe_bp)
    app.register_blueprint(account_bp)
    app.register_blueprint(dishes_bp)

    @app.route("/")
    def index():
        return {"status": "C00K_Wan backend is running"}

    return app


if __name__ == "__main__":
    create_app().run(debug=True)
