import axios from 'axios';
import {
  ALLOWED_EXTENSIONS, API_URL, CHAT_TIMEOUT_MS, FORM_TIMEOUT_MS, TIMEOUT_MS, USE_MOCK,
} from '../utils/constants';

// One client for every endpoint. The base URL comes only from constants.js (VITE_API_URL).
// Long default timeout: the first request after the server starts loads the models.
const client = axios.create({ baseURL: API_URL, timeout: TIMEOUT_MS });

// An error the screens can explain in the user's language: `code` picks the message,
// `message` is the English fallback (the same text the app showed before).
export class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

function toApiError(err) {
  if (err instanceof ApiError) return err;
  if (err.response) {
    const { status, data } = err.response;
    const serverCode = typeof data?.code === 'string' ? data.code.toUpperCase() : null;
    const code = serverCode
      || (status === 413 ? 'FILE_TOO_LARGE' : null)
      || ([502, 503, 504].includes(status) ? 'UNAVAILABLE' : 'SERVER');
    const message = (typeof data?.error === 'string' && data.error) || `Server error (${status}).`;
    return new ApiError(message, code, status);
  }
  if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
    return new ApiError('The server took too long to respond. Try again in a moment.', 'TIMEOUT');
  }
  return new ApiError(
    `Cannot reach the backend at ${API_URL}. Check that the Flask server is running.`, 'NETWORK');
}

async function call(request) {
  try {
    const res = await request();
    return res.data;
  } catch (err) {
    throw toApiError(err);
  }
}

const badResponse = () =>
  new ApiError('The server sent an answer the app could not read.', 'BAD_RESPONSE');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Demo data (used when VITE_USE_MOCK=true) ---------- */
const MOCK_OCR = {
  bn: 'জন্ম সনদের জন্য আবেদন',
  ta: 'பிறப்புச் சான்றிதழ் விண்ணப்பம்',
  en: 'Application for birth certificate',
};

const MOCK_FAQ = {
  question: 'What documents are required for a birth certificate?',
  answer:
    // Demo text only. Wording follows the verified cert_01/cert_02 entries in docs/FAQ_AUDIT_BN.md.
    '[Demo answer] For a new birth registration in West Bengal, the Janma-Mrityu Tathya portal asks for one address proof (Aadhaar, EPIC voter ID or Khadya Sathi card) and the hospital discharge certificate. Check the full document list on the portal before applying.',
};

const MOCK_CHAT_NOT_FOUND = {
  en: '[Demo] I could not find this in my information.',
  bn: '[ডেমো] আমার তথ্যে এটি খুঁজে পাইনি।',
  ta: '[டெமோ] என் தகவலில் இதைக் கண்டுபிடிக்க முடியவில்லை.',
};

// Demo form result: boxes are laid out over the real picture, in its own pixels,
// so the overlay can be checked without the backend.
async function mockFormResult(file, language, target) {
  const { width, height } = await imageSize(file);
  const rows = [
    ['field', 'Name of applicant', 'Ananya Das'],
    ['field', 'Date of birth', '12/04/2001'],
    ['text', null, 'Declaration by the applicant'],
    ['field', 'Address', 'Ward 7, Siliguri'],
    ['text', null, 'Signature'],
  ];
  const blocks = rows.map(([type, label, value], i) => {
    const text = type === 'field' ? `${label}: ${value}` : value;
    const box = {
      x: Math.round(width * 0.08), y: Math.round(height * (0.1 + i * 0.16)),
      w: Math.round(width * (type === 'field' ? 0.8 : 0.5)), h: Math.round(height * 0.06),
    };
    const block = { id: i + 1, type, label, value, text, box, confidence: 0.9 - i * 0.1 };
    if (target && target !== language) {
      block.translated = type === 'field'
        ? { label: `[demo ${target}] ${label}`, value }
        : { text: `[demo ${target}] ${value}` };
      block.translation_error = i === 4 ? 'Demo: this block could not be translated.' : null;
      if (i === 4) block.translated = null;
    }
    return block;
  });
  return {
    language, target_language: target || null, engine: 'demo',
    line_count: blocks.length,
    text: blocks.map((b) => b.text).join('\n'),
    confidence: 0.71, confidence_level: 'medium',
    warning: 'Medium confidence: please double-check names, dates and amounts.',
    timing_ms: { ocr: 1200, translate: target && target !== language ? 900 : 0 },
    blocks,
  };
}

function imageSize(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new ApiError('The file is not a valid image.', 'INVALID_IMAGE')); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/* ---------- API functions ---------- */
export async function extractText(file, language) {
  if (USE_MOCK) {
    await wait(800);
    return { text: MOCK_OCR[language], confidence: 0.72, language };
  }
  const form = new FormData();
  form.append('image', file);
  form.append('language', language);
  return call(() => client.post('/api/ocr/extract', form));
}

export async function translateText(text, srcLang, tgtLang) {
  if (USE_MOCK) {
    await wait(700);
    return { translated_text: `[demo ${srcLang}→${tgtLang}] ${text}`, src_lang: srcLang, tgt_lang: tgtLang };
  }
  return call(() =>
    client.post('/api/translate/translate', { text, src_lang: srcLang, tgt_lang: tgtLang })
  );
}

export async function generateSpeech(text, language) {
  if (USE_MOCK) {
    await wait(500);
    return { audio_url: null };
  }
  return call(() => client.post('/api/tts/generate', { text, language }));
}

export async function askFaq(query, language) {
  if (USE_MOCK) {
    await wait(600);
    const q = query.toLowerCase();
    const hit = q.includes('birth') || q.includes('জন্ম') || q.includes('பிறப்பு');
    return hit
      ? { matched: true, ...MOCK_FAQ, confidence: 0.9 }
      : { matched: false, answer: null, confidence: 0 };
  }
  return call(() => client.post('/api/faq/ask', { query, language }));
}

// POST /api/form/process (API_CONTRACT.md section 9). Boxes come back in pixels of the
// image that was sent, so the caller must display exactly this file.
export async function processForm(file, language, targetLanguage) {
  const target = targetLanguage && targetLanguage !== language ? targetLanguage : null;
  let data;
  if (USE_MOCK) {
    await wait(1500);
    data = await mockFormResult(file, language, target);
  } else {
    const form = new FormData();
    form.append('image', file, uploadName(file));
    form.append('language', language);
    if (target) form.append('target_language', target);
    data = await call(() => client.post('/api/form/process', form, { timeout: FORM_TIMEOUT_MS }));
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.blocks)) throw badResponse();
  return data;
}

// The backend checks the extension, and camera files are sometimes named without one
function uploadName(file) {
  const name = file.name || 'photo';
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (ALLOWED_EXTENSIONS.includes(ext)) return name;
  return `${name.replace(/\.[^.]*$/, '') || 'photo'}.${file.type === 'image/png' ? 'png' : 'jpg'}`;
}

// POST /api/chat (API_CONTRACT.md section 8). known=false still comes with an answer:
// a short "not found" message already in the requested language.
export async function askChat(question, language) {
  let data;
  if (USE_MOCK) {
    await wait(900);
    const q = question.toLowerCase();
    const hit = q.includes('birth') || q.includes('জন্ম') || q.includes('பிறப்பு');
    data = hit
      ? {
        question, language, known: true, fallback_used: false,
        answer: MOCK_FAQ.answer,
        sources: [{ faq_id: 'faq-001', question: MOCK_FAQ.question, score: 0.88, urls: ['https://example.org/demo-source'] }],
      }
      : { question, language, known: false, fallback_used: false, answer: MOCK_CHAT_NOT_FOUND[language] || MOCK_CHAT_NOT_FOUND.en, sources: [] };
  } else {
    data = await call(() => client.post('/api/chat', { question, language }, { timeout: CHAT_TIMEOUT_MS }));
  }
  if (!data || typeof data.answer !== 'string' || typeof data.known !== 'boolean') throw badResponse();
  return { ...data, sources: Array.isArray(data.sources) ? data.sources : [] };
}

export async function sendFeedback(feature, helpful, details = {}) {
  if (USE_MOCK) {
    await wait(200);
    return { status: 'ok' };
  }
  return call(() => client.post('/api/feedback', { feature, helpful, details }));
}

export async function checkHealth() {
  if (USE_MOCK) return { status: 'mock' };
  return call(() => client.get('/api/health'));
}

// Backend may return "/audio/x.mp3" (relative) or a full URL
export const resolveAudioUrl = (url) =>
  !url ? null : url.startsWith('http') ? url : `${API_URL}${url}`;
