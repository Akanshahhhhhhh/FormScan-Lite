import { useEffect, useRef, useState } from 'react';
import { processForm } from '../services/api';
import { ALLOWED_EXTENSIONS, ALLOWED_TYPES, MAX_FILE_MB } from '../utils/constants';
import { prepareImage } from '../utils/prepareImage';
import ImagePicker from './ImagePicker';
import LoadingButton from './LoadingButton';
import ResultSkeleton from './ResultSkeleton';
import LanguageSelect from './LanguageSelect';
import ConfidenceBar from './ConfidenceBar';
import FormOverlay from './FormOverlay';
import FormBlocks from './FormBlocks';
import FeedbackButtons from './FeedbackButtons';
import { defaultsFor, useLang } from '../i18n/LanguageContext';

const MAX_BYTES = MAX_FILE_MB * 1024 * 1024;

// Checks done before anything is sent (the backend repeats them)
function checkFile(f) {
  const ext = f.name?.includes('.') ? f.name.split('.').pop().toLowerCase() : '';
  if (!ALLOWED_TYPES.includes(f.type) || (ext && !ALLOWED_EXTENSIONS.includes(ext))) return 'INVALID_FILE_TYPE';
  if (f.size > MAX_BYTES) return 'FILE_TOO_LARGE';
  return null;
}

const seconds = (ms) => (Number.isFinite(ms) ? (ms / 1000).toFixed(1) : null);

export default function Tab4_ReadForm() {
  const { t, uiLang } = useLang();
  const [formLang, setFormLang] = useState(() => defaultsFor(uiLang).docLang);
  const [targetLang, setTargetLang] = useState(() => defaultsFor(uiLang).targetLang);
  const [file, setFile] = useState(null);         // exactly the file that is uploaded
  const [preview, setPreview] = useState(null);   // object URL of that same file
  const [result, setResult] = useState(null);     // { data, preview, formLang, targetLang }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);       // { code, message }
  const [activeId, setActiveId] = useState(null);
  const busy = useRef(false);                     // blocks a second request at once

  // Free object URLs that are no longer shown
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  useEffect(() => { setTargetLang(defaultsFor(uiLang).targetLang); }, [uiLang]);

  // Translation language must differ from the form's language
  useEffect(() => {
    if (targetLang === formLang) setTargetLang(formLang === 'en' ? 'bn' : 'en');
  }, [formLang, targetLang]);

  const message = (err) => {
    const key = `err.${err.code}`;
    const text = t(key, { mb: MAX_FILE_MB });
    return text === key ? err.message : text;
  };

  const handleFile = async (e) => {
    const picked = e.target.files?.[0];
    if (!picked || busy.current) return;
    setError(null);
    const problem = checkFile(picked);
    if (problem) {
      setError({ code: problem });
      return;
    }
    const ready = await prepareImage(picked);
    if (ready.size > MAX_BYTES) {
      setError({ code: 'FILE_TOO_LARGE' });
      return;
    }
    setFile(ready);
    setPreview(URL.createObjectURL(ready));
    setResult(null);
    setActiveId(null);
  };

  const handleProcess = async () => {
    if (!file || busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    setResult(null);
    setActiveId(null);
    const sent = { preview, formLang, targetLang };
    try {
      const data = await processForm(file, formLang, targetLang);
      setResult({ data, ...sent });
    } catch (err) {
      setError({ code: err.code || 'SERVER', message: err.message });
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  const data = result?.data;
  const level = data?.confidence_level;
  const showWarning = level === 'low' || level === 'medium';
  const ocrS = seconds(data?.timing_ms?.ocr);
  const trS = seconds(data?.timing_ms?.translate);
  const totalS = seconds((data?.timing_ms?.ocr || 0) + (data?.timing_ms?.translate || 0));
  const translated = result && result.targetLang !== result.formLang && Boolean(data?.target_language ?? result.targetLang);

  return (
    <section className="panel">
      <h2>{t('form.title')}</h2>
      <p className="lead">{t('form.lead')}</p>

      <div className="row">
        <LanguageSelect id="form-lang" label={t('form.formLang')} value={formLang} disabled={loading}
          onChange={(v) => { setFormLang(v); setResult(null); }} />
        <LanguageSelect id="form-target" label={t('translateTo')} value={targetLang} exclude={formLang}
          disabled={loading} onChange={(v) => { setTargetLang(v); setResult(null); }} />
      </div>

      <ImagePicker id="form-file" label={t('form.photo')} file={file} preview={preview}
        compact={Boolean(result)} disabled={loading} onChange={handleFile} />

      <LoadingButton onClick={handleProcess} disabled={!file || loading}
        busy={loading} busyLabel={t('form.loading')}>
        {t('form.button')}
      </LoadingButton>

      {loading && <p className="hint form-wait" role="status">{t('form.wait')}</p>}
      {error && <p className="error" role="alert">{message(error)}</p>}
      {loading && <ResultSkeleton lines={5} />}

      {data && (
        <div className="result form-result">
          <h3>{t('form.found')}</h3>
          <p className="form-stats">
            <span>{t('form.lines', { n: data.line_count ?? data.blocks.length })}</span>
            {totalS && (
              <span>
                {t('form.time', { s: totalS })}
                {translated && ocrS && trS ? ` (${t('form.timeSplit', { ocr: ocrS, tr: trS })})` : ''}
              </span>
            )}
          </p>

          <ConfidenceBar value={data.confidence} level={level} />
          {showWarning && (
            <p className={`warning warning-${level}`} role="note">
              {uiLang === 'en' && data.warning ? data.warning : t(`form.warn.${level}`)}
            </p>
          )}

          {data.blocks.length === 0 ? (
            <p className="result-empty">{t('form.none')}</p>
          ) : (
            <>
              <FormOverlay src={result.preview} blocks={data.blocks} activeId={activeId} onSelect={setActiveId} />
              <h3 className="blocks-title">{t('form.blocksTitle')}</h3>
              <FormBlocks blocks={data.blocks} sourceLang={result.formLang}
                targetLang={translated ? result.targetLang : null}
                activeId={activeId} onSelect={setActiveId} />
            </>
          )}

          {data.text && (
            <details className="form-alltext" open>
              <summary>{t('form.allText', { n: data.line_count ?? data.blocks.length })}</summary>
              <pre className={`output text-${result.formLang}`}>{data.text}</pre>
            </details>
          )}

          <FeedbackButtons feature="form" details={{ text: data.text, language: result.formLang, target: result.targetLang }} />
        </div>
      )}
    </section>
  );
}
