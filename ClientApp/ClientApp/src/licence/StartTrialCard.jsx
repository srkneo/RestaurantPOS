import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { Field, readErrors, send } from '../ui/forms';

// SELF1 (owner, 25 Dec 2026): a shop PC without a key starts its 30-day free trial with a mobile number. The key comes by itself.
export default function StartTrialCard({ onStatus }) {
  const t = useT();
  const { showToast } = useToast();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/licence/start-trial', 'POST', { phone: phone.trim() });
      if (res.ok) {
        showToast(t('trial.started'));
        window.dispatchEvent(new Event('licence-changed'));
        onStatus(await res.json());
      } else setError((await readErrors(res)).general || t('common.error'));
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="pos-card border-success d-flex flex-column gap-3" onSubmit={start} noValidate aria-labelledby="trial-title">
      <h2 className="h5 mb-0" id="trial-title">{t('trial.title')}</h2>
      <p className="mb-0">{t('trial.text')}</p>
      <Field id="trial-phone" label={t('signup.ownerPhone')} hint={t('trial.phoneHint')} error={error}>
        <input id="trial-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} className="form-control" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <div><button type="submit" className="btn btn-success btn-lg px-4" disabled={busy}>{busy ? t('trial.starting') : t('trial.start')}</button></div>
    </form>
  );
}
