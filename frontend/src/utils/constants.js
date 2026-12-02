// Backend address. Set VITE_API_URL in frontend/.env (for example http://<laptop-ip>:5000).
// If it is not set, use the same computer that served this page, on port 5000, so a phone
// that opened http://<laptop-ip>:5173 also reaches the backend on that laptop.
function resolveApiUrl() {
  const fromEnv = (import.meta.env.VITE_API_URL || '').trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:5000`;
  }
  return '';
}

export const API_URL = resolveApiUrl();
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

export const LANGUAGES = [
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'en', name: 'English', native: 'English' },
];

export const langName = (code) =>
  LANGUAGES.find((l) => l.code === code)?.name || code;

// OCR confidence below this is flagged for the user to check
export const LOW_CONFIDENCE = 0.6;
export const MAX_FILE_MB = 10;
export const ALLOWED_TYPES = ['image/jpeg', 'image/png'];

// Request time limits (ms). Form processing runs OCR and then translates every block:
// about 6 s for a clean form, 15-30 s for a photo, more on the first request after start-up.
export const TIMEOUT_MS = 120000;
export const FORM_TIMEOUT_MS = 240000;
export const CHAT_TIMEOUT_MS = 60000;

// The backend checks the file extension, so only these names are accepted
export const ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg'];
