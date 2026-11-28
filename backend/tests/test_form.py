"""Tests for FORM PROCESSING (/api/form/process).
No internet, no torch, no OCR engine: OCR and translation are replaced by fakes.
"""
import io
import os
import sys

import pytest
from flask import Flask
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from routes.form_routes import form_bp          # noqa: E402
from services import form_service               # noqa: E402


def W(text, x, y, w=60, h=20, conf=0.9):
    return {"text": text, "conf": conf, "x": x, "y": y, "w": w, "h": h}


# 4 lines. Given in a mixed-up order on purpose.
WORDS = [
    W("Kumar", 170, 10), W("Name", 10, 10), W(":", 75, 10, w=8), W("Ravi", 100, 12),
    W("Age:", 10, 50), W("34", 100, 50),
    W("Time", 10, 90), W("10:30", 100, 92),
    W("Address", 10, 130), W("Chennai", 400, 131),
]


@pytest.fixture
def fake_ocr(monkeypatch):
    monkeypatch.setattr(form_service, "get_word_boxes",
                        lambda path, lang: (list(WORDS), "tesseract"))


@pytest.fixture
def client():
    app = Flask(__name__)
    app.register_blueprint(form_bp)
    return app.test_client()


def png_bytes():
    buf = io.BytesIO()
    Image.new("RGB", (20, 20), "white").save(buf, "PNG")
    return buf.getvalue()


def send(client, data=None, name="form.png", **fields):
    body = dict(fields)
    if data is not None:
        body["image"] = (io.BytesIO(data), name)
    return client.post("/api/form/process", data=body,
                       content_type="multipart/form-data")


# ---------------------------------------------------------------- lines and fields
def test_lines_are_in_reading_order_and_split():
    blocks = form_service.build_blocks(form_service.group_lines(WORDS))
    assert len(blocks) == 4
    assert (blocks[0]["type"], blocks[0]["label"], blocks[0]["value"]) == ("field", "Name", "Ravi Kumar")
    assert (blocks[1]["type"], blocks[1]["label"], blocks[1]["value"]) == ("field", "Age", "34")
    assert blocks[2]["type"] == "text" and blocks[2]["text"] == "Time 10:30"   # 10:30 is not split
    assert (blocks[3]["type"], blocks[3]["label"], blocks[3]["value"]) == ("field", "Address", "Chennai")  # big gap


def test_boxes_are_returned():
    blocks = form_service.build_blocks(form_service.group_lines(WORDS))
    assert blocks[0]["box"]["x"] == 10 and blocks[0]["box"]["y"] == 10
    assert blocks[0]["box"]["w"] > 0 and blocks[0]["box"]["h"] > 0


def test_process_without_target_does_not_translate(fake_ocr, monkeypatch):
    def boom(*a):
        raise AssertionError("translate must not be called")
    monkeypatch.setattr(form_service, "translate_text", boom)
    r = form_service.process_form("x.png", "ta")
    assert r["line_count"] == 4 and r["engine"] == "tesseract"
    assert all("translated" not in b for b in r["blocks"])
    assert r["text"].splitlines()[0] == "Name: Ravi Kumar"
    assert r["confidence_level"] == "high"          # 0.9 >= 0.80 for tesseract


def test_no_text_found(monkeypatch):
    monkeypatch.setattr(form_service, "get_word_boxes", lambda p, l: ([], "tesseract"))
    r = form_service.process_form("x.png", "ta")
    assert r["blocks"] == [] and r["confidence"] == 0.0 and r["warning"]


# ---------------------------------------------------------------- small photos
def test_upscale_factor(monkeypatch):
    monkeypatch.delenv("FORM_UPSCALE", raising=False)
    assert form_service._upscale_factor(480) == 3.0          # capped at 3
    assert form_service._upscale_factor(1200) == pytest.approx(1.5)
    assert form_service._upscale_factor(2400) == 1.0         # big photo: not changed
    monkeypatch.setenv("FORM_UPSCALE", "off")
    assert form_service._upscale_factor(480) == 1.0


def test_tesseract_boxes_are_scaled_back(monkeypatch, tmp_path):
    monkeypatch.delenv("FORM_UPSCALE", raising=False)
    path = tmp_path / "small.png"
    Image.new("RGB", (600, 100), "white").save(path)         # 600 px wide -> scale 3
    seen = {}

    def fake_data(image, lang, output_type):
        seen["size"] = image.size
        seen["lang"] = lang
        return {"text": ["Name", "", "x"], "conf": ["90", "-1", "-1"],
                "left": [30, 0, 0], "top": [60, 0, 0], "width": [90, 0, 0], "height": [30, 0, 0]}
    monkeypatch.setattr(form_service.ocr_service.pytesseract, "image_to_data", fake_data)
    items = form_service._boxes_tesseract(str(path))
    assert seen["size"] == (1800, 300)                       # it was made bigger
    assert seen["lang"] == "tam+eng"                         # bilingual forms
    assert len(items) == 1 and items[0]["text"] == "Name" and items[0]["conf"] == 0.9
    assert (items[0]["x"], items[0]["y"], items[0]["w"], items[0]["h"]) == (10, 20, 30, 10)


# ---------------------------------------------------------------- noise and long lines
def test_low_confidence_noise_is_dropped(monkeypatch):
    items = [W("Name", 10, 10, conf=0.9), W("junk", 100, 10, conf=0.05)]
    monkeypatch.setattr(form_service, "_boxes_tesseract", lambda p: list(items))
    got, engine = form_service.get_word_boxes("x.png", "ta")
    assert [i["text"] for i in got] == ["Name"] and engine == "tesseract"


def test_long_line_with_a_colon_is_not_a_field():
    words = [W(f"w{i}", 10 + i * 40, 10, w=30) for i in range(8)] + [W(":", 340, 10, w=5), W("x", 360, 10, w=10)]
    blocks = form_service.build_blocks(form_service.group_lines(words))
    assert blocks[0]["type"] == "text"                       # label would be 8 words


# ---------------------------------------------------------------- translation
def test_each_block_is_translated_separately(fake_ocr, monkeypatch):
    calls = []

    def fake(text, source, target):
        calls.append(text)
        return f"[{target}] {text}"
    monkeypatch.setattr(form_service, "translate_text", fake)
    r = form_service.process_form("x.png", "en", "ta")
    assert "Name" in calls and "Ravi Kumar" in calls and "Age" in calls
    assert "34" not in calls                       # numbers stay as they are
    assert "Time 10:30" in calls                   # a plain text line is translated whole
    b = r["blocks"][0]
    assert b["translated"] == {"label": "[ta] Name", "value": "[ta] Ravi Kumar"}
    assert r["blocks"][1]["translated"]["value"] == "34"
    assert r["timing_ms"]["translate"] >= 0


def test_one_failing_block_does_not_stop_the_others(fake_ocr, monkeypatch):
    def fake(text, source, target):
        if text == "Age":
            raise RuntimeError("model busy")
        return "ok"
    monkeypatch.setattr(form_service, "translate_text", fake)
    r = form_service.process_form("x.png", "en", "ta")
    assert r["blocks"][1]["translation_error"] == "model busy"
    assert r["blocks"][1]["translated"]["label"] is None
    assert r["blocks"][0]["translation_error"] is None
    assert r["blocks"][3]["translated"]["label"] == "ok"


def test_same_language_is_not_translated(fake_ocr, monkeypatch):
    monkeypatch.setattr(form_service, "translate_text",
                        lambda *a: (_ for _ in ()).throw(AssertionError("no")))
    r = form_service.process_form("x.png", "en", "en")
    assert all("translated" not in b for b in r["blocks"])


def test_too_many_blocks_are_skipped(monkeypatch):
    monkeypatch.setattr(form_service, "MAX_TRANSLATE_BLOCKS", 2)
    monkeypatch.setattr(form_service, "translate_text", lambda t, s, g: "ok")
    blocks = [{"type": "text", "text": f"line {i}", "label": None, "value": None}
              for i in range(5)]
    form_service.translate_blocks(blocks, "en", "ta")
    assert blocks[0]["translated"]["text"] == "ok"
    assert blocks[4]["translated"]["text"] is None and blocks[4]["translation_error"]


def test_english_and_junk_blocks_are_not_translated_in_a_tamil_form(monkeypatch):
    calls = []
    monkeypatch.setattr(form_service, "translate_text", lambda t, s, g: calls.append(t) or "EN")
    blocks = [
        {"type": "text", "label": None, "value": "Government of Tamil Nadu", "text": "Government of Tamil Nadu"},
        {"type": "text", "label": None, "value": "&", "text": "&"},
        {"type": "text", "label": None, "value": "ரீ", "text": "ரீ"},
        {"type": "text", "label": None, "value": "தமிழ்நாடு அரசு", "text": "தமிழ்நாடு அரசு"},
    ]
    form_service.translate_blocks(blocks, "ta", "en")
    assert calls == ["தமிழ்நாடு அரசு"]                       # only the real Tamil text
    assert blocks[0]["translated"]["text"] == "Government of Tamil Nadu"   # kept as it is
    assert blocks[3]["translated"]["text"] == "EN"


def test_bilingual_line_sends_only_the_tamil_words_to_english(monkeypatch):
    calls = []
    monkeypatch.setattr(form_service, "translate_text", lambda t, s, g: calls.append(t) or "Mother's name")
    blocks = [{"type": "field", "label": "Name of Mother / தாயின் பெயர்", "value": "",
               "text": "Name of Mother / தாயின் பெயர்: "}]
    form_service.translate_blocks(blocks, "ta", "en")
    assert calls == ["தாயின் பெயர்"]
    assert blocks[0]["translated"]["label"] == "Mother's name"


def test_translate_text_accepts_string_or_dict(monkeypatch):
    import types
    fake_mod = types.ModuleType("services.translation_service")
    fake_mod.translate = lambda t, s, g: {"translated_text": " hello "}
    monkeypatch.setitem(sys.modules, "services.translation_service", fake_mod)
    assert form_service.translate_text("x", "ta", "en") == "hello"
    fake_mod.translate = lambda t, s, g: "plain"
    assert form_service.translate_text("x", "ta", "en") == "plain"


# ---------------------------------------------------------------- the route
def test_route_ok(client, fake_ocr, monkeypatch):
    monkeypatch.setattr(form_service, "translate_text", lambda t, s, g: "T")
    r = send(client, png_bytes(), language="en", target_language="ta")
    assert r.status_code == 200
    j = r.get_json()
    assert j["line_count"] == 4 and j["blocks"][0]["translated"]["label"] == "T"
    assert j["target_language"] == "ta"


def test_route_leaves_no_upload_behind(client, fake_ocr):
    from routes import form_routes
    os.makedirs(form_routes.UPLOAD_DIR, exist_ok=True)
    before = set(os.listdir(form_routes.UPLOAD_DIR))
    send(client, png_bytes(), language="ta")
    assert set(os.listdir(form_routes.UPLOAD_DIR)) == before


def test_route_missing_image(client):
    r = send(client, None, language="ta")
    assert r.status_code == 400 and r.get_json()["code"] == "MISSING_IMAGE"


def test_route_wrong_file_type(client):
    r = send(client, b"hello", name="form.pdf")
    assert r.status_code == 400 and r.get_json()["code"] == "INVALID_FILE_TYPE"


def test_route_not_a_real_image(client):
    r = send(client, b"this is not an image", name="form.png")
    assert r.status_code == 400 and r.get_json()["code"] == "INVALID_IMAGE"


def test_route_bad_language(client):
    r = send(client, png_bytes(), language="fr")
    assert r.status_code == 400 and r.get_json()["code"] == "UNSUPPORTED_LANGUAGE"


def test_route_bad_target(client):
    r = send(client, png_bytes(), language="ta", target_language="fr")
    assert r.status_code == 400 and r.get_json()["code"] == "UNSUPPORTED_TARGET"


def test_route_too_big(client, monkeypatch):
    from routes import form_routes
    monkeypatch.setattr(form_routes, "MAX_BYTES", 10)
    r = send(client, png_bytes(), language="ta")
    assert r.status_code == 413 and r.get_json()["code"] == "FILE_TOO_LARGE"


def test_route_engine_error_is_500(client, monkeypatch):
    def boom(p, l):
        raise RuntimeError("engine died")
    monkeypatch.setattr(form_service, "get_word_boxes", boom)
    r = send(client, png_bytes(), language="ta")
    assert r.status_code == 500 and r.get_json()["code"] == "FORM_FAILED"


# ---------------------------------------------------------------- batch translation
import pytest as _pytest


@_pytest.fixture(autouse=True)
def _batch_uses_translate_text(monkeypatch):
    """In tests, translate_batch calls the (faked) translate_text one by one,
    so no test loads the real translation model."""
    monkeypatch.setattr(
        form_service, "translate_batch",
        lambda texts, source, target: [form_service.translate_text(t, source, target) for t in texts],
    )


def test_blocks_are_translated_in_one_batch_call(monkeypatch):
    calls = []

    def fake_batch(texts, source, target):
        calls.append(list(texts))
        return ["T:" + t for t in texts]
    monkeypatch.setattr(form_service, "translate_batch", fake_batch)
    blocks = [
        {"type": "field", "label": "Name", "value": "Ravi", "text": "Name: Ravi"},
        {"type": "text", "label": None, "value": None, "text": "Name"},
        {"type": "text", "label": None, "value": None, "text": "Address line"},
    ]
    form_service.translate_blocks(blocks, "en", "ta")
    assert len(calls) == 1                                   # ONE call for the whole form
    assert calls[0] == ["Name", "Ravi", "Address line"]      # same text only once
    assert blocks[0]["translated"] == {"label": "T:Name", "value": "T:Ravi"}
    assert blocks[1]["translated"]["text"] == "T:Name"
    assert blocks[2]["translated"]["text"] == "T:Address line"
    assert blocks[0]["translation_error"] is None


def test_batch_failure_falls_back_to_one_by_one(monkeypatch):
    def broken_batch(texts, source, target):
        raise RuntimeError("batch broke")
    monkeypatch.setattr(form_service, "translate_batch", broken_batch)
    monkeypatch.setattr(form_service, "translate_text", lambda t, s, g: "one:" + t)
    blocks = [
        {"type": "text", "label": None, "value": None, "text": "Name"},
        {"type": "text", "label": None, "value": None, "text": "Address line"},
    ]
    form_service.translate_blocks(blocks, "en", "ta")
    assert blocks[0]["translated"]["text"] == "one:Name"
    assert blocks[1]["translated"]["text"] == "one:Address line"
    assert blocks[0]["translation_error"] is None


# ---------------------------------------------------------------- polish tests
def test_glossary_word_is_not_sent_to_the_model(monkeypatch):
    sent = []

    def fake_batch(texts, source, target):
        sent.extend(texts)
        return ["T:" + t for t in texts]
    monkeypatch.setattr(form_service, "translate_batch", fake_batch)
    blocks = [{"type": "field", "label": "Name", "value": "\u0b86\u0ba3\u0bcd\u200c",
               "text": "Name: x"}]
    form_service.translate_blocks(blocks, "ta", "en")
    assert blocks[0]["translated"]["value"] == "Male"      # fixed word, ZWNJ ignored
    assert all("\u0b86\u0ba3\u0bcd" not in t for t in sent)


def test_numbers_stay_in_a_mixed_line():
    text = "12, \u0b95\u0bbe\u0ba8\u0bcd\u0ba4\u0bbf \u0ba4\u0bc6\u0bb0\u0bc1, Chennai"
    sent = form_service._prepare(text, "ta", "en")
    assert sent.startswith("12,")
    assert "Chennai" not in sent


def test_clean_marks_removes_table_border_marks():
    assert form_service._clean_marks("| Arun Kumar") == "Arun Kumar"
    assert form_service._clean_marks("Name | | Arun") == "Name Arun"
    assert form_service._clean_marks("a/b 12|5") == "a/b 12|5"      # not a border
    assert form_service._clean_marks(None) is None


def test_process_form_cleans_border_marks(monkeypatch):
    raw = {"text": "Name | | Arun\n| 12/05/2020",
           "blocks": [{"type": "field", "label": "Name", "value": "| Arun Kumar",
                       "text": "Name: | Arun Kumar",
                       "translated": {"label": "Name", "value": "| Arun Kumar"}}]}
    monkeypatch.setattr(form_service, "_process_form_raw", lambda p, l, t=None: raw)
    out = form_service.process_form("x.png", "en")
    b = out["blocks"][0]
    assert b["value"] == "Arun Kumar" and b["text"] == "Name: Arun Kumar"
    assert b["translated"]["value"] == "Arun Kumar"
    assert out["text"] == "Name Arun\n12/05/2020"
