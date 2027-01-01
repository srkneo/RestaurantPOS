import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import Icon from '../../ui/Icon';
import { timeText } from '../look/lookData';
import { lineText, loadChanges, madeText } from './changeData';

// HELP4: "Changes made here", with Undo on each line. An undo is a line of its own; no line is ever changed or removed.
export default function ChangeList({ onBack, onUndo }) {
  const { t } = useI18n();
  const title = useRef(null);
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState(null);
  useEffect(() => {
    const stop = new AbortController();
    title.current?.focus();
    loadChanges(stop.signal).then((list) => { if (!stop.signal.aborted) setSaid(list); });
    return () => stop.abort();
  }, [round]);
  const list = Array.isArray(said) ? said : null;
  return (
    <article className="help-answer" aria-labelledby="help-change-title" aria-busy={!said}>
      <button type="button" className="btn btn-link help-return" onClick={onBack}><Icon name="chevron-left" />{t('helpBox.back')}</button>
      <h3 id="help-change-title" ref={title} tabIndex={-1}>{t('helpChange.list')}</h3>
      <div className="help-look" role="status">
        {!said && <p className="pos-hint mb-0">{t('common.loading')}</p>}
        {list?.length === 0 && <p className="mb-0">{t('helpChange.listNone')}</p>}
        {list?.length > 0 && <p className="pos-hint mb-0">{t('helpChange.listHint')}</p>}
        {said && !list && <p className="mb-0">{t(said.state === 'notYours' ? 'helpChange.notYours' : 'helpChange.cardFailed')}</p>}
      </div>
      {said && !list && said.state !== 'notYours' && <button type="button" className="btn btn-outline-secondary" onClick={() => { setSaid(null); setRound(round + 1); }}>{t('common.retry')}</button>}
      {list?.length > 0 && (
        <ul className="help-changes">
          {list.map((c) => {
            const what = c.undoOf ? t('helpChange.undoOf', { what: madeText(c, t) }) : madeText(c, t);
            return (
              <li key={c.id}>
                <div>
                  <strong>{what}</strong>
                  {c.lines.map((line) => lineText(line, t)).map(({ label, before, after }) => <span key={label}>{label}: {before} → {after}</span>)}
                  <small>{[timeText(c.at), c.by, c.approvedBy && t('helpChange.allowed', { name: c.approvedBy }), c.reason, c.undone && t('helpChange.wasUndone')].filter(Boolean).join(' · ')}</small>
                </div>
                {c.mayUndo && <button type="button" className="btn btn-outline-secondary" aria-label={t('helpChange.undoLine', { name: what })} onClick={() => onUndo(c)}>{t('helpChange.undo')}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
