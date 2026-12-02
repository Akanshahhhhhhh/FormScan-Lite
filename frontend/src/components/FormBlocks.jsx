import { useEffect, useRef } from 'react';
import { useLang } from '../i18n/LanguageContext';

// One row per block: what is on the form, and its translation beside it (stacked on phones).
export default function FormBlocks({ blocks, sourceLang, targetLang, activeId, onSelect }) {
  const { t, langLabel } = useLang();
  const listRef = useRef(null);
  const showTranslation = Boolean(targetLang) && targetLang !== sourceLang;

  // When a box on the photo is tapped, bring its row into view
  useEffect(() => {
    if (activeId == null) return;
    const row = listRef.current?.querySelector(`[data-id="${activeId}"]`);
    row?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [activeId]);

  return (
    <div className={`blocks ${showTranslation ? 'blocks-two' : ''}`}>
      {showTranslation && (
        <div className="blocks-head" aria-hidden="true">
          <span>{t('form.original')}</span>
          <span>{t('form.translation', { lang: langLabel(targetLang) })}</span>
        </div>
      )}
      <ol className="block-list" ref={listRef}>
        {blocks.map((b, i) => {
          const isField = b.type === 'field';
          return (
            <li key={b.id ?? i} data-id={b.id} className={`block ${activeId === b.id ? 'block-active' : ''}`}>
              <button type="button" className="block-select" onClick={() => onSelect(b.id)}
                aria-pressed={activeId === b.id} aria-label={t('form.showOnPhoto', { n: i + 1 })}>
                <span className={`block-num block-num-${isField ? 'field' : 'text'}`}>{i + 1}</span>
              </button>
              <div className={`block-col text-${sourceLang}`}>
                <span className={`block-type type-${isField ? 'field' : 'text'}`}>
                  {isField ? t('form.typeField') : t('form.typeText')}
                </span>
                <Original block={b} />
              </div>
              {showTranslation && (
                <div className={`block-col block-tr text-${targetLang}`}>
                  <span className="block-tr-label">{t('form.translation', { lang: langLabel(targetLang) })}</span>
                  <Translated block={b} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Original({ block }) {
  if (block.type === 'field') {
    return (
      <p className="block-text">
        <span className="block-label">{block.label}</span>{' '}
        <span className="block-value">{block.value || '—'}</span>
      </p>
    );
  }
  return <p className="block-text">{block.text || block.value}</p>;
}

function Translated({ block }) {
  const { t } = useLang();
  const tr = block.translated;
  const err = block.translation_error;
  const has = tr && (tr.text || tr.label || tr.value);

  if (!has) {
    const skipped = typeof err === 'string' && err.toLowerCase().startsWith('skipped');
    return (
      <p className="block-text block-missing" title={typeof err === 'string' ? err : undefined}>
        {skipped ? t('form.skipped') : err ? t('form.trFailed') : t('form.notTranslated')}
      </p>
    );
  }
  // A line can come back partly translated (for example the date kept, the label failed).
  // Never fill a gap with the original text: mark it instead.
  const gap = <span className="block-missing">{t('form.notTranslated')}</span>;
  if (block.type === 'field') {
    return (
      <>
        <p className="block-text">
          <span className="block-label">{tr.label || gap}</span>{' '}
          <span className="block-value">{tr.value || (block.value ? gap : '—')}</span>
        </p>
        {err && <p className="hint block-partial">{t('form.partial')}</p>}
      </>
    );
  }
  return <p className="block-text">{tr.text}</p>;
}
