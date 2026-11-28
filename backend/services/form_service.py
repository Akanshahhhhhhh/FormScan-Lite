"""
form_service.py  -  FORM PROCESSING (new feature).

This is separate from the existing "text processing" (ocr_service.py, /api/ocr).
It does not change ocr_service.py. It only re-uses its Tesseract / EasyOCR setup.

process_form(image_path, language, target_language=None) does:
  1. Read every word (or phrase) of the photo WITH its position (x, y, width, height).
       Tamil            -> Tesseract
       Bengali, English -> EasyOCR
  2. Group the pieces into lines, top to bottom, left to right.
  3. Split each line into  label : value  (by a colon, or by a big gap).
  4. If target_language is given, translate EACH block separately
     (a block that fails does not stop the other blocks).

Nothing here needs the internet, except the translation step.
"""
import logging
import os
import re
import statistics
import time

from services import ocr_service

log = logging.getLogger(__name__)

SUPPORTED_LANGUAGES = ("en", "bn", "ta")

LINE_TOLERANCE = 0.5      # same line if the middles are closer than 0.5 x typical height
GAP_FACTOR = 2.5          # a gap wider than 2.5 x typical height splits label | value
MAX_TRANSLATE_BLOCKS = 40  # translation is slow (1-5 s each), so there is a limit

# Small photos (for example 480 px wide) make Tesseract guess badly. Before reading,
# a small photo is made bigger (up to 3 times, to about 1800 px wide). The boxes
# are scaled back, so they still fit the ORIGINAL photo.
# To switch it off for a comparison:  set FORM_UPSCALE=off   (Command Prompt)
UPSCALE_TARGET_WIDTH = 1800
UPSCALE_MAX = 3.0

# Indian forms are usually bilingual (English / Tamil), so Tesseract reads both.
TESSERACT_LANGS = "tam+eng"
# Pieces with a lower confidence than this are noise (stamps, logos, dots) and are dropped.
MIN_WORD_CONF = 0.20
# A label is short. A longer line with a colon is a sentence, not  label : value.
MAX_LABEL_WORDS = 6


# ------------------------------------------------------------ 1. words + positions
def _item(text, conf, x, y, w, h):
    return {"text": text, "conf": float(conf), "x": float(x), "y": float(y),
            "w": float(w), "h": float(h)}


def _upscale_factor(width):
    if os.environ.get("FORM_UPSCALE", "auto").strip().lower() == "off":
        return 1.0
    if width <= 0 or width >= UPSCALE_TARGET_WIDTH:
        return 1.0
    return min(UPSCALE_MAX, UPSCALE_TARGET_WIDTH / width)


def _boxes_tesseract(image_path):
    from PIL import Image
    resample = getattr(Image, "Resampling", Image).LANCZOS
    with Image.open(image_path) as image:
        scale = _upscale_factor(image.width)
        if scale > 1.0:
            image = image.convert("RGB").resize(
                (round(image.width * scale), round(image.height * scale)), resample)
        data = ocr_service.pytesseract.image_to_data(
            image, lang=TESSERACT_LANGS, output_type=ocr_service.pytesseract.Output.DICT)
    items = []
    for i, text in enumerate(data["text"]):
        text = (text or "").strip()
        if not text:
            continue
        try:
            conf = float(data["conf"][i])
        except (TypeError, ValueError):
            continue
        if conf < 0:
            continue
        items.append(_item(text, conf / 100, data["left"][i] / scale, data["top"][i] / scale,
                           data["width"][i] / scale, data["height"][i] / scale))
    return items


def _boxes_easyocr(image_path):
    reader = ocr_service.get_easyocr_reader()
    items = []
    for bbox, text, conf in reader.readtext(image_path):
        text = (text or "").strip()
        if not text:
            continue
        xs = [p[0] for p in bbox]
        ys = [p[1] for p in bbox]
        items.append(_item(text, conf, min(xs), min(ys),
                           max(xs) - min(xs), max(ys) - min(ys)))
    return items


def get_word_boxes(image_path, language):
    """Returns (items, engine). Each item: text, conf (0-1), x, y, w, h."""
    if language == "ta":
        items, engine = _boxes_tesseract(image_path), "tesseract"
    else:
        items, engine = _boxes_easyocr(image_path), "easyocr"
    return [it for it in items if it["conf"] >= MIN_WORD_CONF], engine


# ------------------------------------------------------------ 2. lines
def group_lines(items):
    """Group items into lines (top to bottom); each line is sorted left to right."""
    if not items:
        return []
    heights = [it["h"] for it in items if it["h"] > 0]
    typical = statistics.median(heights) if heights else 10.0
    tolerance = max(5.0, LINE_TOLERANCE * typical)

    lines = []
    for it in sorted(items, key=lambda i: i["y"] + i["h"] / 2):
        cy = it["y"] + it["h"] / 2
        if lines and abs(cy - lines[-1]["cy"]) <= tolerance:
            line = lines[-1]
            line["items"].append(it)
            line["cy"] += (cy - line["cy"]) / len(line["items"])
        else:
            lines.append({"cy": cy, "items": [it]})
    return [sorted(line["items"], key=lambda i: i["x"]) for line in lines]


# ------------------------------------------------------------ 3. label : value
def _join(items):
    return " ".join(it["text"] for it in items)


def _find_colon(text):
    """Position of the first colon that is a label separator (not the colon in 10:30)."""
    for m in re.finditer(r"[:：]", text):
        i = m.start()
        before = text[i - 1] if i > 0 else ""
        after = text[i + 1] if i + 1 < len(text) else ""
        if before.isdigit() and after.isdigit():
            continue
        return i
    return -1


def split_line(items):
    """Returns (type, label, value). type is 'field' or 'text'."""
    text = _join(items)
    i = _find_colon(text)
    if i > 0:
        label = text[:i].strip()
        if label and len(label.split()) <= MAX_LABEL_WORDS:
            return "field", label, text[i + 1:].strip()

    typical = statistics.median([it["h"] for it in items if it["h"] > 0] or [10.0])
    segments = [[items[0]]]
    for prev, cur in zip(items, items[1:]):
        gap = cur["x"] - (prev["x"] + prev["w"])
        if gap > GAP_FACTOR * typical:
            segments.append([cur])
        else:
            segments[-1].append(cur)
    if len(segments) == 2 and len(_join(segments[0]).split()) <= MAX_LABEL_WORDS:
        return "field", _join(segments[0]), _join(segments[1])
    return "text", None, text


def build_blocks(lines):
    blocks = []
    for n, items in enumerate(lines, 1):
        kind, label, value = split_line(items)
        x1 = min(it["x"] for it in items)
        y1 = min(it["y"] for it in items)
        x2 = max(it["x"] + it["w"] for it in items)
        y2 = max(it["y"] + it["h"] for it in items)
        blocks.append({
            "id": n,
            "type": kind,
            "label": label,
            "value": value,
            "text": (f"{label}: {value}" if kind == "field" else value),
            "box": {"x": round(x1), "y": round(y1),
                    "w": round(x2 - x1), "h": round(y2 - y1)},
            "confidence": round(sum(it["conf"] for it in items) / len(items), 3),
        })
    return blocks


# ------------------------------------------------------------ 4. translation
def translate_text(text, source, target):
    """One block at a time. Uses the existing translation_service (not changed)."""
    from services.translation_service import translate
    result = translate(text, source, target)
    if isinstance(result, dict):
        result = result.get("translated_text") or result.get("text") or ""
    elif isinstance(result, (tuple, list)):
        result = result[0] if result else ""
    return str(result).strip()


def _worth_translating(value):
    """Do not translate numbers, dates, IDs (mostly digits)."""
    letters = sum(ch.isalpha() for ch in value)
    digits = sum(ch.isdigit() for ch in value)
    return letters >= 2 and digits <= letters


_SCRIPT_RANGES = {"ta": (0x0B80, 0x0BFF), "bn": (0x0980, 0x09FF)}


def _has_script(text, source):
    r = _SCRIPT_RANGES.get(source)
    return bool(r) and any(r[0] <= ord(c) <= r[1] for c in text)


def _prepare(text, source, target):
    """What to send to the translator, or None when the block does not need it
    (already English, only symbols, or mostly numbers).
    For a bilingual line (English / Tamil) going to English, only the Tamil words
    are sent, because the English half is already English."""
    if not text:
        return None
    if source in _SCRIPT_RANGES:
        if not _has_script(text, source):
            return None
        if target == "en":
            text = " ".join(w for w in text.split()
                            if _has_script(w, source) or any(c.isdigit() for c in w))
    return text if _worth_translating(text) else None


def translate_batch(texts, source, target):
    """Many texts in one go (fast). Returns a list in the same order."""
    from services.translation_service import translate_many
    return translate_many(texts, source, target)


def translate_blocks(blocks, source, target):
    # 1. Which texts need translating? Each different text only once.
    wanted, seen = [], set()
    for b in blocks:
        parts = [b["label"], b["value"]] if b["type"] == "field" else [b["text"]]
        for p in parts:
            send = _prepare(p, source, target)
            if send is not None and send not in seen and _glossary_lookup(send, source, target) is None:
                seen.add(send)
                wanted.append(send)

    skipped = wanted[MAX_TRANSLATE_BLOCKS:]
    wanted = wanted[:MAX_TRANSLATE_BLOCKS]
    done = {}                                   # text -> (translation, error)
    for t in skipped:
        done[t] = (None, "Skipped: too many blocks on this form")

    # 2. Translate them all in one call.
    if wanted:
        try:
            outs = translate_batch(wanted, source, target)
            if len(outs) != len(wanted):
                raise ValueError("translator returned the wrong number of lines")
            for t, o in zip(wanted, outs):
                done[t] = (str(o).strip(), None)
        except Exception as e:                  # big call failed: try one by one
            log.warning("Batch translation failed (%s), trying one by one", e)
            failures = 0
            for t in wanted:
                if failures >= 3:               # model is broken: do not wait 30 more times
                    done[t] = (None, "Translation not available")
                    continue
                try:
                    done[t] = (translate_text(t, source, target), None)
                    failures = 0
                except Exception as e2:         # one bad block must not stop the rest
                    log.warning("Block translation failed: %s", e2)
                    done[t] = (None, str(e2)[:200])
                    failures += 1

    # 3. Put the results back into the blocks.
    def tr(text):
        """Returns (text to show, error). A block that needs no translation stays as it is."""
        send = _prepare(text, source, target)
        if send is None:
            return text, None
        fixed = _glossary_lookup(send, source, target)
        if fixed is not None:
            return fixed, None
        return done.get(send, (None, "Not translated"))

    for blk in blocks:
        errors = []
        if blk["type"] == "field":
            label_t, err = tr(blk["label"])
            if err:
                errors.append(err)
            value_t, err = tr(blk["value"])
            if err:
                errors.append(err)
            blk["translated"] = {"label": label_t, "value": value_t}
        else:
            text_t, err = tr(blk["text"])
            if err:
                errors.append(err)
            blk["translated"] = {"text": text_t}
        blk["translation_error"] = "; ".join(errors) if errors else None
    return blocks


# ------------------------------------------------------------ main API
def process_form(image_path, language, target_language=None):
    if language not in SUPPORTED_LANGUAGES:
        raise ValueError(f"Unsupported language: {language}")

    t0 = time.time()
    items, engine = get_word_boxes(image_path, language)
    ocr_ms = round((time.time() - t0) * 1000)

    result = {"language": language, "target_language": target_language,
              "engine": engine, "line_count": 0, "blocks": [], "text": "",
              "confidence": 0.0, "confidence_level": "low",
              "warning": ocr_service.WARNING_NO_TEXT,
              "timing_ms": {"ocr": ocr_ms, "translate": 0}}
    if not items:
        return result

    blocks = build_blocks(group_lines(items))
    confidence = sum(it["conf"] for it in items) / len(items)
    level = ocr_service.confidence_level(confidence, engine)
    result.update({
        "line_count": len(blocks),
        "blocks": blocks,
        "text": "\n".join(b["text"] for b in blocks),
        "confidence": round(confidence, 3),
        "confidence_level": level,
        "warning": {"low": ocr_service.WARNING_LOW,
                    "medium": ocr_service.WARNING_MEDIUM,
                    "high": None}[level],
    })

    if target_language and target_language != language:
        t1 = time.time()
        translate_blocks(blocks, language, target_language)
        result["timing_ms"]["translate"] = round((time.time() - t1) * 1000)
    return result


# ------------------------------------------------------------ polish: glossary, border marks
import re as _re

# Common one-word values. The model turns a single word into odd text (ஆண் -> "The man").
_GLOSSARY = {
    ("ta", "en"): {
        "ஆண்": "Male", "பெண்": "Female", "திருநங்கை": "Transgender",
        "இல்லை": "Nil", "ஆண் குழந்தை": "Male", "பெண் குழந்தை": "Female",
    },
    ("bn", "en"): {
        "পুরুষ": "Male", "মহিলা": "Female", "নারী": "Female", "ছেলে": "Male", "মেয়ে": "Female",
    },
}


def _glossary_lookup(text, source, target):
    """Fixed English word for a common one-word value, or None."""
    table = _GLOSSARY.get((source, target))
    if not table or not isinstance(text, str):
        return None
    key = text.replace("\u200c", "").strip().strip(".:,;|/ ").strip()
    return table.get(key)


# Table borders are read as "|" by Tesseract. Remove them (standalone or at the edges).
_PIPE_TOKEN = _re.compile(r"(?:(?<=\s)|^)[|\u00a6]+(?=\s|$)")


def _clean_marks(s):
    if not isinstance(s, str):
        return s
    s = _PIPE_TOKEN.sub("", s)
    s = s.strip(" |\u00a6")
    return _re.sub(r"[ \t]{2,}", " ", s)


def _clean_result(result):
    if not isinstance(result, dict):
        return result
    if isinstance(result.get("text"), str):
        result["text"] = "\n".join(_clean_marks(line) for line in result["text"].split("\n"))
    for b in result.get("blocks") or []:
        for k in ("label", "value", "text"):
            if isinstance(b.get(k), str):
                b[k] = _clean_marks(b[k])
        tr = b.get("translated")
        if isinstance(tr, dict):
            for k, v in list(tr.items()):
                if isinstance(v, str):
                    tr[k] = _clean_marks(v)
    return result


_process_form_raw = process_form


def process_form(image_path, language, target_language=None):
    """Same as before, then removes table border marks from the result."""
    return _clean_result(_process_form_raw(image_path, language, target_language))
