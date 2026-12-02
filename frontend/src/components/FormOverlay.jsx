import { useState } from 'react';
import { useLang } from '../i18n/LanguageContext';

// The form photo with one box per block drawn on top.
// Boxes are pixels of the uploaded image (API_CONTRACT.md section 9: x, y = top-left corner,
// w, h = size). The SVG uses the image's own pixel size as its viewBox and covers the image
// exactly, so the boxes stay aligned at any screen size and keep the image's aspect ratio.
export default function FormOverlay({ src, blocks, activeId, onSelect }) {
  const { t } = useLang();
  const [size, setSize] = useState(null);

  const clamp = (box) => {
    if (!size || !box) return null;
    const x = Math.max(0, Math.min(Number(box.x), size.w));
    const y = Math.max(0, Math.min(Number(box.y), size.h));
    const w = Math.max(0, Math.min(Number(box.w), size.w - x));
    const h = Math.max(0, Math.min(Number(box.h), size.h - y));
    return [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0 ? { x, y, w, h } : null;
  };

  return (
    <figure className="form-figure">
      <div className="form-canvas">
        <img
          src={src}
          alt={t('form.imageAlt')}
          onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        />
        {size && (
          <svg className="form-boxes" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden="true">
            {blocks.map((b) => {
              const box = clamp(b.box);
              if (!box) return null;
              return (
                <rect
                  key={b.id}
                  data-id={b.id}
                  className={`box box-${b.type === 'field' ? 'field' : 'text'}${activeId === b.id ? ' box-active' : ''}`}
                  x={box.x} y={box.y} width={box.w} height={box.h}
                  vectorEffect="non-scaling-stroke"
                  onClick={() => onSelect(b.id)}
                >
                  <title>{b.text}</title>
                </rect>
              );
            })}
          </svg>
        )}
      </div>
      <figcaption className="form-legend">
        <span><i className="swatch swatch-field" />{t('form.typeField')}</span>
        <span><i className="swatch swatch-text" />{t('form.typeText')}</span>
        <span className="hint">{t('form.tapHint')}</span>
      </figcaption>
    </figure>
  );
}
