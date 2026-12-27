import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { send } from '../ui/forms';

const URL = '/api/help/ai/pc';
const LOOK_AGAIN = 5000;

// HELP2, shop PC (Admin > Licence): add or remove the AI helper without a new setup. Not shown on the website, on a weak PC, and
// as long as the model was not measured.
export default function HelpAiPcCard() {
  const t = useT();
  const { showToast } = useToast();
  const [pc, setPc] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(URL);
      if (res.ok) setPc(await res.json());
    } catch { /* the next look tells more */ }
  }, []);
  useEffect(() => { load(); }, [load]);
  // The download goes on without this page; while it is open, it shows how far it is.
  const moving = pc?.offered && ['waiting', 'loading', 'askData'].includes(pc.state);
  useEffect(() => {
    if (!moving) return undefined;
    const timer = setInterval(load, LOOK_AGAIN);
    return () => clearInterval(timer);
  }, [moving, load]);

  if (!pc?.offered) return null;
  const choose = (wanted, mobileData = false) => async () => {
    setBusy(true);
    try {
      const res = await send(URL, 'PUT', { wanted, mobileData });
      if (!res.ok) throw new Error(String(res.status));
      setPc(await res.json());
    } catch {
      showToast(t('common.error'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const says = {
    waiting: t('helpAi.pcWaiting'),
    loading: t('helpAi.pcLoading', { percent: pc.percent }),
    askData: t('helpAi.pcAskData', { gb: pc.gigabytes }),
    ready: t('helpAi.pcReady'),
    failed: t(pc.problem === 'disk' ? 'helpAi.pcDisk' : 'helpAi.pcDamaged'),
  }[pc.state];
  return (
    <section className="pos-card d-flex flex-column gap-2" aria-labelledby="help-ai-pc">
      <h2 id="help-ai-pc" className="h5 mb-0">{t('helpAi.pcTitle')}</h2>
      <p className="pos-hint mb-0">{t('helpAi.pcIntro')}</p>
      {says && <p className="mb-0" role="status">{says}</p>}
      {pc.state === 'loading' && <progress className="w-100" max="100" value={pc.percent} aria-label={t('helpAi.pcTitle')} />}
      <div className="d-flex flex-wrap gap-2">
        {pc.state === 'off' && <button type="button" className="btn btn-primary" disabled={busy} onClick={choose(true)}>{t('helpAi.pcAdd', { gb: pc.gigabytes })}</button>}
        {pc.state === 'askData' && <button type="button" className="btn btn-primary" disabled={busy} onClick={choose(true, true)}>{t('helpAi.pcYesData')}</button>}
        {pc.state === 'failed' && <button type="button" className="btn btn-primary" disabled={busy} onClick={choose(true)}>{t('common.retry')}</button>}
        {pc.state !== 'off' && <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={choose(false)}>{t('helpAi.pcRemove')}</button>}
      </div>
    </section>
  );
}
