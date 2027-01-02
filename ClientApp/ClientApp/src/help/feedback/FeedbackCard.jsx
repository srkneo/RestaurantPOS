import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import Icon from '../../ui/Icon';
import { sendFeedback } from './feedbackData';
import { KINDS, LONGEST, SHORTEST } from './feedbackRead';

// HELP5: what would be sent to AllInOne POS: the exact words and the kind. Only "Yes, send" sends it. "No" has the focus, so Enter
// alone never does; two presses on Yes are one message.
export default function FeedbackCard({ start, page, onBack, onDone }) {
  const { t } = useI18n();
  const title = useRef(null);
  const no = useRef(null);
  const box = useRef(null);
  const sending = useRef(false);
  const [kind, setKind] = useState(start.kind);
  const [text, setText] = useState(start.text);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState(null);
  const length = text.trim().length;
  const done = reply?.state === 'sent' || reply?.state === 'kept';

  useEffect(() => { (start.text.trim().length < SHORTEST ? box : no).current?.focus(); }, [start]);
  useEffect(() => { if (done) title.current?.focus(); }, [done]);

  const yes = async () => {
    if (sending.current) return;
    if (length < SHORTEST) {
      setReply({ state: 'short' });
      box.current?.focus();
      return;
    }
    sending.current = true;
    setBusy(true);
    setReply(null);
    const said = await sendFeedback({ kind, text: text.trim(), page });
    // After it went out this card never sends again.
    sending.current = said.state === 'sent' || said.state === 'kept';
    setBusy(false);
    setReply(said);
  };

  return (
    <article className="help-answer" aria-labelledby="help-feedback-title" aria-busy={busy}>
      <button type="button" className="btn btn-link help-return" onClick={done ? onDone : onBack}><Icon name="chevron-left" />{t('helpBox.back')}</button>
      <h3 id="help-feedback-title" ref={title} tabIndex={-1}>{t(done ? 'helpFeedback.thanks' : 'helpFeedback.title')}</h3>
      {done && (
        <>
          <div role="status">
            <p className="mb-1">{t(`helpFeedback.${reply.state}`)}</p>
            {reply.id != null && <p className="pos-hint mb-0">{t('helpFeedback.number', { number: reply.id })}</p>}
          </div>
          <blockquote className="help-words">{text.trim()}</blockquote>
        </>
      )}
      {!done && (
        <>
          <fieldset className="help-choices">
            <legend className="fs-6 fw-semibold">{t('helpFeedback.what')}</legend>
            {KINDS.map((one) => (
              <label key={one} className="help-choice">
                <input type="radio" name="help-feedback" value={one} checked={kind === one} disabled={busy} onChange={() => setKind(one)} />
                <span>{t(`helpFeedback.kind.${one}`)}</span>
              </label>
            ))}
          </fieldset>
          <div className="w-100">
            <label htmlFor="help-feedback-text" className="form-label">{t('helpFeedback.words')}</label>
            <textarea id="help-feedback-text" ref={box} className="form-control" rows={4} maxLength={LONGEST} value={text} readOnly={busy} aria-describedby="help-feedback-count help-feedback-goes"
              aria-invalid={reply?.state === 'short'} onChange={(e) => { setText(e.target.value); setReply(null); }} />
            <p id="help-feedback-count" className="pos-hint mb-0">{t('helpFeedback.count', { count: length, most: LONGEST })}</p>
          </div>
          <p id="help-feedback-goes" className="pos-hint mb-0">{t('helpFeedback.goes')}</p>
          {reply && <p className="text-danger mb-0" role="alert">{reply.message || t(`helpFeedback.${reply.state}`, { least: SHORTEST })}</p>}
          <p className="fw-semibold mb-0">{t('helpFeedback.nothingYet')}</p>
          <div className="help-support">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={yes}>{t(busy ? 'helpFeedback.busy' : 'helpFeedback.yes')}</button>
            <button type="button" className="btn btn-outline-secondary" ref={no} disabled={busy} onClick={onBack}>{t('helpBox.no')}</button>
          </div>
        </>
      )}
    </article>
  );
}
