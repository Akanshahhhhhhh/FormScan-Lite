import { useEffect, useState } from 'react';
import { extractText, translateText } from '../services/api';
import { ALLOWED_TYPES, LOW_CONFIDENCE, MAX_FILE_MB } from '../utils/constants';
import ImagePicker from './ImagePicker';
import LoadingButton from './LoadingButton';
import ResultSkeleton from './ResultSkeleton';
import LanguageSelect from './LanguageSelect';
import ConfidenceBar from './ConfidenceBar';
import AudioPlayer from './AudioPlayer';
import FeedbackButtons from './FeedbackButtons';
import { defaultsFor, useLang } from '../i18n/LanguageContext';

export default function Tab1_ReadDocument() {
  const { t, uiLang } = useLang();
  const [docLang, setDocLang] = useState(() => defaultsFor(uiLang).docLang);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [ocr, setOcr] = useState(null);         // { text, confidence }
  const [text, setText] = useState('');         // editable OCR text
  const [targetLang, setTargetLang] = useState(() => defaultsFor(uiLang).targetLang);
  const [translation, setTranslation] = useState('');
  const [loading, setLoading] = useState('');   // '' | 'ocr' | 'translate'
  const [error, setError] = useState('');

  // Free the preview URL when the file changes
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  // When the interface language changes, translate into the new language by default
  useEffect(() => { setTargetLang(defaultsFor(uiLang).targetLang); }, [uiLang]);

  // Target language must differ from document language
  useEffect(() => {
    if (targetLang === docLang) setTargetLang(docLang === 'en' ? 'bn' : 'en');
  }, [docLang, targetLang]);

  const handleFile = (e) => {
    const f = e.target.files[0];
    setError('');
    setOcr(null);
    setTranslation('');
    if (!f) return;
    if (!ALLOWED_TYPES.includes(f.type)) {
      setError(t('read.badType'));
      return;
    }
    if (f.size > MAX_FILE_MB * 1024 * 1024) {
      setError(t('read.tooBig', { mb: MAX_FILE_MB }));
      return;
    }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const handleRead = async () => {
    setLoading('ocr');
    setError('');
    setTranslation('');
    try {
      const res = await extractText(file, docLang);
      setOcr(res);
      setText(res.text || '');
      if (!res.text) setError(t('read.noText'));
    } catch (e) {
      setError(e.message);
    }
    setLoading('');
  };

  const handleTranslate = async () => {
    setLoading('translate');
    setError('');
    try {
      const res = await translateText(text, docLang, targetLang);
      setTranslation(res.translated_text);
    } catch (e) {
      setError(e.message);
    }
    setLoading('');
  };

  return (
    <section className="panel">
      <h2>{t('read.title')}</h2>
      <p className="lead">{t('read.lead')}</p>

      <div className="row">
        <LanguageSelect id="doc-lang" label={t('read.docLang')} value={docLang} onChange={setDocLang} />
      </div>

      <ImagePicker id="doc-file" label={t('read.photo')} file={file} preview={preview} onChange={handleFile} />

      <LoadingButton onClick={handleRead} disabled={!file || !!loading}
        busy={loading === 'ocr'} busyLabel={t('read.loading')}>
        {t('read.button')}
      </LoadingButton>

      {error && <p className="error" role="alert">{error}</p>}
      {loading === 'ocr' && <ResultSkeleton lines={4} />}

      {ocr && text && (
        <div className="result">
          <h3>{t('read.found')}</h3>
          <ConfidenceBar value={ocr.confidence} />
          {ocr.confidence < LOW_CONFIDENCE && (
            <p className="warning">{t('read.lowWarn')}</p>
          )}
          <textarea
            className={`text-${docLang}`}
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={t('read.textAria')}
          />
          <AudioPlayer text={text} language={docLang} />

          <div className="row row-end">
            <LanguageSelect id="target-lang" label={t('translateTo')} value={targetLang} onChange={setTargetLang} exclude={docLang} />
            <LoadingButton onClick={handleTranslate} disabled={!text.trim() || !!loading}
              busy={loading === 'translate'} busyLabel={t('translate.loading')}>
              {t('translate.button')}
            </LoadingButton>
          </div>

          {loading === 'translate' && <ResultSkeleton />}

          {translation && (
            <div className="result-inner">
              <h3>{t('translation')}</h3>
              <p className={`output text-${targetLang}`}>{translation}</p>
              <AudioPlayer text={translation} language={targetLang} />
            </div>
          )}

          <FeedbackButtons feature="read_document" details={{ text, docLang, confidence: ocr.confidence }} />
        </div>
      )}
    </section>
  );
}
