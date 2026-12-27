import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { useToast } from '../ui/ToastContext';
import { Field, readErrors, send } from '../ui/forms';
import { KINDS, MAX_TEXT, MIN_TEXT, StateBadge, newId, when } from './feedback';

// FEED1 (owner, 25 Dec 2026): a user of the software writes to the people who make it: a problem, an idea or something else. Below it
// is what this business sent before, with the state and the answer. On a shop PC without internet it is kept and goes out later.
export default function SendFeedbackPage() {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const [kind, setKind] = useState('problem');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  // The same number until it is sent, so a second press or a second try makes no second line.
  const id = useRef(newId());

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/feedback');
      setSent(res.ok ? await res.json() : []);
    } catch {
      setSent([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    if (text.trim().length < MIN_TEXT) {
      setError(t('feed.tooShort'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/feedback', 'POST', { kind, text: text.trim(), page: '/account/feedback', language: lang, clientId: id.current });
      if (res.ok) {
        const { sent: gone } = await res.json();
        showToast(t(gone ? 'feed.thanks' : 'feed.kept'));
        setText('');
        id.current = newId();
        load();
      } else setError((await readErrors(res)).general || t('common.error'));
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="pos-page">
      <div className="pos-page-head"><h1>{t('feed.title')}</h1></div>
      <div className="d-flex flex-column gap-3" style={{ maxWidth: 680 }}>
        <form className="pos-card p-3 d-flex flex-column gap-3" onSubmit={submit} noValidate>
          <p className="mb-0">{t('feed.intro')}</p>
          <div>
            <div className="form-label" id="feed-kind">{t('feed.kind')}</div>
            <div className="d-flex flex-wrap gap-2" role="group" aria-labelledby="feed-kind">
              {KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} className={`btn ${kind === k ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setKind(k)}>{t(`feed.kind.${k}`)}</button>
              ))}
            </div>
          </div>
          <Field id="feed-text" label={t(`feed.ask.${kind}`)} hint={t('feed.hint')} error={error}>
            <textarea id="feed-text" className="form-control" rows={5} maxLength={MAX_TEXT} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <p className="pos-hint mb-0">{t('feed.withIt')}</p>
          <div><button type="submit" className="btn btn-primary px-4" disabled={busy}>{t('feed.send')}</button></div>
        </form>
        <section aria-labelledby="feed-before">
          <h2 className="h5" id="feed-before">{t('feed.before')}</h2>
          {sent === null && <StateMessage kind="loading" />}
          {sent?.length === 0 && <p className="text-body-secondary mb-0">{t('feed.none')}</p>}
          <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
            {(sent ?? []).map((f) => (
              <li key={f.id} className="pos-card p-3">
                <div className="d-flex flex-wrap gap-2 align-items-center mb-1">
                  <strong>{t(`feed.kind.${f.kind}`)}</strong>
                  <StateBadge status={f.sent ? f.status : 'waiting'} />
                  <small className="text-body-secondary">{when(f.createdAt)}{f.userName && ` · ${f.userName}`}</small>
                </div>
                <p className="mb-0" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{f.text}</p>
                {f.answer && (
                  <div className="border-start border-3 border-success ps-2 mt-2">
                    <small className="text-body-secondary">{t('feed.answer')} {when(f.answeredAt)}</small>
                    <p className="mb-0" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{f.answer}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
