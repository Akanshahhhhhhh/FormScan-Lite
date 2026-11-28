"""
form_routes.py  -  POST /api/form/process   (FORM PROCESSING, new feature)

Separate from the existing text processing (/api/ocr). Does not change it.

Multipart form fields:
    image            png / jpg / jpeg, max 10 MB            (required)
    language         en | bn | ta   (language of the form)  (default en)
    target_language  en | bn | ta   (translate every block) (optional)

Errors are {error, code}: MISSING_IMAGE, INVALID_FILE_TYPE, UNSUPPORTED_LANGUAGE,
UNSUPPORTED_TARGET, FILE_TOO_LARGE (413), INVALID_IMAGE, FORM_FAILED (500).
"""
import io
import logging
import os
import uuid

from flask import Blueprint, jsonify, request
from PIL import Image

from services import form_service

log = logging.getLogger(__name__)

form_bp = Blueprint("form_processing", __name__)

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPLOAD_DIR = os.path.join(BACKEND_DIR, "uploads")
ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg"}
MAX_BYTES = 10 * 1024 * 1024


def _error(message, code, status):
    return jsonify({"error": message, "code": code}), status


@form_bp.route("/api/form/process", methods=["POST"])
def process_form():
    file = request.files.get("image")
    if file is None or not file.filename:
        return _error("No image was sent. Use the form field 'image'.", "MISSING_IMAGE", 400)

    name = file.filename
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ALLOWED_EXTENSIONS:
        return _error("Only png, jpg and jpeg images are accepted.", "INVALID_FILE_TYPE", 400)

    language = (request.form.get("language") or "en").strip().lower()
    if language not in form_service.SUPPORTED_LANGUAGES:
        return _error("language must be en, bn or ta.", "UNSUPPORTED_LANGUAGE", 400)

    target = (request.form.get("target_language") or "").strip().lower() or None
    if target and target not in form_service.SUPPORTED_LANGUAGES:
        return _error("target_language must be en, bn or ta.", "UNSUPPORTED_TARGET", 400)

    data = file.read()
    if len(data) > MAX_BYTES:
        return _error("The image is bigger than 10 MB.", "FILE_TOO_LARGE", 413)
    try:
        Image.open(io.BytesIO(data)).verify()
    except Exception:
        return _error("The file is not a valid image.", "INVALID_IMAGE", 400)

    os.makedirs(UPLOAD_DIR, exist_ok=True)
    path = os.path.join(UPLOAD_DIR, uuid.uuid4().hex + "." + ext)
    try:
        with open(path, "wb") as f:
            f.write(data)
        return jsonify(form_service.process_form(path, language, target)), 200
    except Exception:
        log.exception("Form processing failed")
        return _error("The form could not be processed. Check logs/app.log.",
                      "FORM_FAILED", 500)
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
