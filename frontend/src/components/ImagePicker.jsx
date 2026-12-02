import { useRef } from 'react';
import { ALLOWED_TYPES, MAX_FILE_MB } from '../utils/constants';
import { useLang } from '../i18n/LanguageContext';
import { IconCamera, IconImage } from './Icons';

// Replaces the browser's own "Choose File" control (always in English) with buttons in the
// interface language. "Take photo" opens the rear camera on phones; "Choose photo" opens the
// gallery or file dialog. Both hand the same change event to onChange, as the old input did.
// `compact`: show only the file name, not the picture (used when the picture is shown elsewhere).
export default function ImagePicker({ id, label, file, preview, onChange, disabled = false, compact = false }) {
  const { t } = useLang();
  const cameraRef = useRef(null);
  const galleryRef = useRef(null);
  const accept = ALLOWED_TYPES.join(',');

  const handle = (e) => {
    onChange(e);
    e.target.value = ''; // lets the same photo be chosen again
  };

  return (
    <div className="field image-picker">
      <span className="field-label" id={`${id}-label`}>{label}</span>

      {compact && file ? (
        <p className="hint picked-name">{file.name}</p>
      ) : preview ? (
        <figure className="picked">
          <img className="preview" src={preview} alt={t('read.previewAlt')} />
          {file && <figcaption className="hint">{file.name}</figcaption>}
        </figure>
      ) : (
        <div className="drop-empty">
          <span className="drop-icon"><IconImage /></span>
          <p className="drop-title">{t('read.emptyTitle')}</p>
          <p className="hint">{t('read.emptyHint', { mb: MAX_FILE_MB })}</p>
        </div>
      )}

      <div className="picker-buttons" role="group" aria-labelledby={`${id}-label`}>
        <button type="button" className="btn-secondary camera-only" disabled={disabled} onClick={() => cameraRef.current?.click()}>
          <IconCamera /><span>{t('read.takePhoto')}</span>
        </button>
        <button type="button" className="btn-secondary" disabled={disabled} onClick={() => galleryRef.current?.click()}>
          <IconImage /><span>{preview ? t('read.changePhoto') : t('read.choosePhoto')}</span>
        </button>
      </div>

      <input ref={galleryRef} id={id} className="visually-hidden" type="file" accept={accept}
        tabIndex={-1} aria-hidden="true" onChange={handle} />
      <input ref={cameraRef} className="visually-hidden" type="file" accept={accept} capture="environment"
        tabIndex={-1} aria-hidden="true" onChange={handle} />
    </div>
  );
}
