"""Loads the translation models in the background when the server starts,
so the first form request is not slow.

It runs one tiny translation per model:
  en -> ta  (en-indic model)
  ta -> en  (indic-en model)
  ta -> bn  (indic-indic model)

Turn it off with the Windows variable WARMUP_TRANSLATION=off
"""
import os
import threading
import time

_started = False
_lock = threading.Lock()

# (text, source, target)
_STEPS = [
    ("Hello", "en", "ta"),
    ("வணக்கம்", "ta", "en"),
    ("வணக்கம்", "ta", "bn"),
]


def _say(msg):
    print("[warmup] " + msg, flush=True)


def _run():
    # The chatbot warm-up imports transformers at the same moment. Two threads
    # importing it together can fail once, so import it here first and retry.
    for _ in range(3):
        try:
            from transformers import AutoModelForSeq2SeqLM  # noqa: F401
            break
        except Exception as exc:
            _say("transformers import not ready yet (%s), waiting" % exc)
            time.sleep(3)

    try:
        from services.translation_service import translate
    except Exception as exc:  # import problem: do not crash the server
        _say("could not import translation_service: %s" % exc)
        return

    t_all = time.time()
    for text, src, tgt in _STEPS:
        for attempt in (1, 2):
            t0 = time.time()
            try:
                translate(text, src, tgt)
                _say("%s -> %s ready (%.1f s)" % (src, tgt, time.time() - t0))
                break
            except Exception as exc:  # one model failing must not stop the others
                _say("%s -> %s FAILED (try %d): %s" % (src, tgt, attempt, exc))
                if attempt == 1:
                    time.sleep(3)
    _say("done in %.1f s" % (time.time() - t_all))


def start_warmup():
    """Start the background warm-up once. Safe to call many times."""
    global _started
    if os.environ.get("WARMUP_TRANSLATION", "on").strip().lower() == "off":
        _say("skipped (WARMUP_TRANSLATION=off)")
        return
    with _lock:
        if _started:
            return
        _started = True
    threading.Thread(target=_run, name="translation-warmup", daemon=True).start()
    _say("started in background")
