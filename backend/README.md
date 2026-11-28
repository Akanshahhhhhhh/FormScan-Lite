# FormScan-Lite Backend

The backend of **FormScan-Lite**, a reader for Indian government documents in English, Bengali and Tamil. It reads text from a photo of a form (OCR), translates it, reads it aloud (text to speech) and answers common questions about government paperwork (FAQ chatbot and an AI chatbot that gives answers with sources).

Backend: Neharin. Frontend (React): Akansha.

Status date: 2026-11-25. Everything listed under "What works" has been run and tested on a Windows laptop.

## What works

| Feature | Endpoint | How it works |
|---|---|---|
| Read text from an image | `POST /api/ocr` | EasyOCR for Bengali and English, Tesseract for Tamil. Returns a confidence score (0 to 1) and a level (low, medium, high) with a warning when the text may be wrong. |
| Translate | `POST /api/translate` | IndicTrans2 distilled models. All directions between English, Bengali and Tamil. |
| Text to speech | `POST /api/tts`, `GET /api/audio/<file>` | Google gTTS. Audio files are saved, so the same text never needs to be made twice. |
| FAQ chatbot | `POST /api/faq`, `GET /api/faq/questions` | Matches the question to 46 hand-written FAQ entries (character 3-gram TF-IDF, no big libraries). |
| Chat (RAG chatbot) | `POST /api/chat` | Finds the best FAQ passages by meaning (multilingual-e5-small embeddings), then Google Gemini writes the answer using only those passages and returns the sources. If nothing matches, it says so in the user's language without calling Gemini. If Gemini is down, it returns the best FAQ text with its links. |
| Feedback | `POST /api/feedback` | Saves a helpful / not helpful vote. No document text is stored. |
| Health check | `GET /api/health` | Returns `{"status": "ok"}`. |

The full request and response shapes, with examples and all error codes, are in [`docs/API_CONTRACT.md`](../docs/API_CONTRACT.md). Every error has the same shape: `{ "error": "message", "code": "short_code" }`.

## What you need before you start

- Windows, Python 3.13 and a virtual environment (this project uses a `venv` folder in the main project folder).
- **Tesseract OCR** with the Tamil language file (`tam.traineddata`), installed at `C:\Program Files\Tesseract-OCR\tesseract.exe`.
- A **Hugging Face account**. The three IndicTrans2 models are gated: open each model page, accept the conditions, then run `hf auth login` once.
  - `ai4bharat/indictrans2-en-indic-dist-200M`
  - `ai4bharat/indictrans2-indic-en-dist-200M`
  - `ai4bharat/indictrans2-indic-indic-dist-320M`
- **Internet** the first time (the models download), and any time new audio is made.
- For the chat endpoint (`/api/chat`):
  - A free **Google AI Studio** key saved in the Windows variable `GEMINI_API_KEY` (set it once with `setx GEMINI_API_KEY "your-key"`, then open a new Command Prompt). Never put the key in a file or in git.
  - Optional: `GEMINI_MODELS`, a comma-separated list of Gemini models to try in order. A model that answers 503, 429, 500 or 404 is skipped and the next one is tried. Example: `setx GEMINI_MODELS "gemini-3-flash-preview,gemini-flash-lite-latest,gemini-flash-latest"`. Model names change often; `list_models.py` is a local helper to see which ones work (do not commit it).
  - The search model `intfloat/multilingual-e5-small` (about 470 MB) downloads the first time it is used.

## Install and run

Use the **Command Prompt** (PowerShell blocks the virtual environment by default). From the main project folder:

```
venv\Scripts\activate
cd backend
pip install -r requirements.txt
python app.py
```

The server starts at `http://127.0.0.1:5000`. Check it by opening `http://127.0.0.1:5000/api/health` in a browser.

Good to know:
- The first Bengali/English OCR request and the first translation in each direction are slow (models load, about 20 seconds). After that translation takes about 1 to 6 seconds. The frontend should show a spinner and allow a timeout of at least 60 seconds.
- The first chat question after the server starts is slower (the search index and model load). The server warms them up by itself at start, so start it about 1 minute before a demo.
- Do **not** install `scikit-learn` or `sentence-transformers` on the project laptop. Windows Application Control blocks a scikit-learn file and it breaks the model libraries. The chat search uses `transformers` and `torch` directly, so neither is needed.
- On the project laptop, one Windows security setting (Windows Application Control) blocks a library file used by EasyOCR, and the server was first started in an Administrator window. It is not confirmed yet whether this is still needed. If the server stops with a DLL error, try an Administrator Command Prompt.

## Run the tests

From the `backend` folder:

```
python -m pip install pytest
python -m pytest
```

This runs the fast tests in under a minute (no internet, no models); 12 slow tests are skipped by default. The chat tests use a fake answer step, so they need no internet and no Gemini key. To also run the slow tests (real translation in all 6 directions and real audio), add `--run-slow`. They need internet and take about 90 seconds:

```
python -m pytest --run-slow
```

To run only the chat tests (15 tests): `python -m pytest tests\test_chat.py`.

The tests are in `backend/tests/`. The test that saves a feedback vote puts `feedback.jsonl` back exactly as it was.

## Demo audio (works without internet)

Making new audio needs internet. To make sure the FAQ voice works on demo day even if the Wi-Fi fails, make all the FAQ answer audio once, with internet on:

```
python make_demo_audio.py
```

It makes about 118 audio files (one for each FAQ answer in each language it has) and saves them in `backend/outputs/audio`. Run it again after any change to the FAQ; files that already exist are not made twice. Use `--dry-run` to only count them. The audio files stay on the laptop that made them. This covers FAQ answers only: voice for a newly scanned document still needs internet.

## Folder guide

```
backend/
  app.py                 starts the server and registers all routes
  config.py              settings
  routes/                one file per endpoint group (ocr, translate, tts, feedback, faq, chat, health)
  services/              the real work: OCR, translation, text to speech, FAQ matching,
                         rag_service.py (finds FAQ passages for chat), llm_service.py (asks Gemini, with fallback)
  data/faqs/faqs.json    the FAQ entries (English, Bengali, Tamil)
  data/rag_index/        saved search vectors for chat (made by the server, can be deleted)
  outputs/audio/         saved audio files
  tests/                 pytest tests
  make_demo_audio.py     makes the FAQ audio ahead of the demo
docs/API_CONTRACT.md     full API description for the frontend
```

## FAQ data

`backend/data/faqs/faqs.json` has 46 entries, written from official government pages (faq-031 to faq-039 come from Akansha's source-checked Bengali file; faq-040 to faq-046 are Tamil Nadu entries added on 2026-11-25). Each entry has a `status`, a `checked` date and a list of `sources`.

- All entries are marked "researched, needs human check". Nobody has checked them yet against the live official pages.
- Entries `faq-016`, `faq-017` and `faq-040` to `faq-046` are about Tamil Nadu (English and Tamil only). Entries `faq-018` and `faq-019` are about West Bengal (English and Bengali only).
- The Bengali and Tamil text was written by an AI assistant and **must be checked by a native speaker before the demo**.
- Fees and rules that change often (for example the Aadhaar update fee) must be checked again on the official site before the demo.

## Chat (RAG) notes

- Search: each FAQ answer is cut into passages of at most 120 words (20 words overlap), turned into vectors, and kept in a plain numpy matrix (a few hundred passages do not need FAISS or Chroma). `retrieve()` in `rag_service.py` is the only function other code calls, so FAISS can be swapped in later if needed.
- A passage must score at least 0.82 to be used. This number still has to be tuned on the Tamil and Bengali test questions.
- Answers come only from the FAQ text, so they are only as good as the FAQ entries (see "FAQ data" above).
- The question text is sent to Google Gemini. Do not send personal document text to `/api/chat`.

## Form processing notes

- New feature, separate from text processing (`/api/ocr`). Files: `services/form_service.py`,
  `routes/form_routes.py`, `tests/test_form.py`. `ocr_service.py` is not changed.
- `POST /api/form/process` with `image`, `language` (en, bn, ta) and optional `target_language`.
  Full description: `docs/API_CONTRACT.md`, section 9.
- Translation uses `translate_many` in `services/translation_service.py`: all blocks go to the
  model in a few big batches (2 beams) instead of one call per block. Blocks that are English,
  numbers or symbols are not sent.
- Speed on the test Tamil form (35 blocks, laptop CPU): 77 s at first, 24 s after skipping
  blocks that need no translation, 15 s with batching. The first request after start loads the model.
- Tests: `python -m pytest tests/test_form.py` (they use fake translation, no internet needed).
- Limits: a blank or low quality photo gives low confidence and wrong words (for example a
  misread Tamil letter gives a wrong English word). Label and value pairs are best on a filled,
  printed form. Handwriting is not supported.

## Known limits

- **Handwriting vs printed forms.** The datasets used for this project are handwritten, but real government forms are mostly printed. Real handwritten test samples scored low confidence (Bengali 0.33, Tamil 0.53), and the app shows a warning when confidence is low. Testing on real printed forms and tuning the confidence thresholds is still to do.
- **Tamil OCR uses Tesseract.** EasyOCR's Tamil model has a known, unresolved bug (open issues on the EasyOCR GitHub), so Tesseract is used for Tamil.
- **Translation quality.** The meaning was correct in all tests, but small details can change. For example, "Rs." was dropped in one Tamil translation (the phone number was kept). Different words can be used for the same thing (for example certificate).
- **Voice quality.** The audio plays correctly, but it has not been checked by a native Bengali or Tamil speaker.
- **Internet.** New audio needs internet (see the demo audio section).
- **Not done yet.** Formal accuracy measurement (CER/WER for OCR, chrF for translation).
