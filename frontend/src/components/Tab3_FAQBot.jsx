import { useEffect, useRef, useState } from 'react';
import { askChat } from '../services/api';
import LanguageSelect from './LanguageSelect';
import LoadingButton from './LoadingButton';
import ResultSkeleton from './ResultSkeleton';
import AudioPlayer from './AudioPlayer';
import FeedbackButtons from './FeedbackButtons';
import { defaultsFor, useLang } from '../i18n/LanguageContext';

// Longest question the chat endpoint accepts (API_CONTRACT.md section 8)
const MAX_QUESTION = 300;

// Example questions that match an entry in the FAQ set
const EXAMPLES = {
  en: ['How do I apply for a digital ration card in West Bengal?', 'How do I update my mobile number in Aadhaar?'],
  bn: ['জন্ম সনদের জন্য কী কী কাগজ লাগে?', 'রেশন কার্ডের জন্য কীভাবে আবেদন করব?', 'স্বাস্থ্য সাথী কার্ড কীভাবে পাব?'],
  ta: ['பிறப்புச் சான்றிதழுக்கு என்ன ஆவணங்கள் தேவை?', 'ஆதாரில் மொபைல் எண்ணை எப்படி மாற்றுவது?'],
};

export default function Tab3_FAQBot() {
  const { t, uiLang } = useLang();
  const [language, setLanguage] = useState(() => defaultsFor(uiLang).faqLang);
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);

  // Ask in the interface language by default
  useEffect(() => {
    setLanguage(defaultsFor(uiLang).faqLang);
    setResult(null);
  }, [uiLang]);

  const handleAsk = async (q = question) => {
    if (!q.trim() || busy.current) return;
    busy.current = true;
    setQuestion(q);
    setLoading(true);
    setError('');
    setResult(null);
    try {
      // POST /api/chat: the answer is written from the matching FAQ entries
      setResult({ ...(await askChat(q.trim(), language)), askedIn: language });
    } catch (e) {
      const key = `err.${e.code}`;
      const text = t(key, { max: MAX_QUESTION });
      setError(text === key ? e.message : text);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <section className="panel">
      <h2>{t('faq.title')}</h2>
      <p className="lead">{t('faq.lead')}</p>

      <LanguageSelect id="faq-lang" label={t('faq.lang')} value={language} onChange={(v) => { setLanguage(v); setResult(null); }} />

      <textarea
        className={`text-${language}`}
        rows={3}
        placeholder={t('faq.placeholder')}
        value={question}
        maxLength={MAX_QUESTION}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleAsk();
          }
        }}
      />

      <div className="examples">
        <span className="hint">{t('faq.try')}</span>
        {EXAMPLES[language].map((q) => (
          <button key={q} className={`chip text-${language}`} onClick={() => handleAsk(q)}>{q}</button>
        ))}
      </div>

      <LoadingButton onClick={() => handleAsk()} disabled={!question.trim() || loading}
        busy={loading} busyLabel={t('faq.loading')}>
        {t('faq.ask')}
      </LoadingButton>

      {error && <p className="error" role="alert">{error}</p>}
      {loading && <ResultSkeleton lines={4} />}

      {result && result.known && (
        <div className="result">
          <p className={`output text-${result.askedIn}`}>{result.answer}</p>
          {result.sources.length > 0 && (
            <div className="sources">
              <h3>{t('faq.sources')}</h3>
              <ul>
                {result.sources.map((s, i) => {
                  const url = Array.isArray(s.urls) ? s.urls.find((u) => /^https?:\/\//.test(u)) : null;
                  const title = s.question || s.faq_id || t('faq.source');
                  return (
                    <li key={s.faq_id || i}>
                      {url
                        ? <a href={url} target="_blank" rel="noopener noreferrer">{title}</a>
                        : <span>{title}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <AudioPlayer text={result.answer} language={result.askedIn} />
          <FeedbackButtons feature="chat" details={{ question, language: result.askedIn, text: result.answer }} />
        </div>
      )}

      {result && !result.known && (
        <div className="result result-empty">
          {/* The server's own "not found" message, already in the chosen language */}
          <p className={`text-${result.askedIn}`}>{result.answer || t('faq.none')}</p>
          <p className="hint">{t('faq.noneHint')}</p>
        </div>
      )}
    </section>
  );
}
