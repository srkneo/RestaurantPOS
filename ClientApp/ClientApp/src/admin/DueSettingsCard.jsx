import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useCapabilities } from '../CapabilityContext';
import { send } from '../ui/forms';

// DUE1b (Mahesh, 13 Dec 2026), owner: turn pay later (due) on, and the most one guest can owe before a manager PIN is needed.
export default function DueSettingsCard() {
  const t = useT();
  const { showToast } = useToast();
  const { has } = useCapabilities();
  const allowed = has('due');
  const [enabled, setEnabled] = useState(false);
  const [max, setMax] = useState('5000');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!allowed) return undefined;
    let alive = true;
    fetch('/api/dues/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (alive && data) { setEnabled(Boolean(data.dueEnabled)); setMax(String(data.maxDuePerGuest)); }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [allowed]);

  if (!allowed) return null;

  const save = async (e) => {
    e.preventDefault();
    const limit = Number(max);
    if (!(limit > 0) || limit > 1000000) { setError(t('dueSettings.invalid')); return; }
    setError('');
    const res = await send('/api/dues/settings', 'PUT', { dueEnabled: enabled, maxDuePerGuest: limit }).catch(() => null);
    if (res?.ok) showToast(t('dueSettings.saved'));
    else setError((await res?.json().catch(() => null))?.message || t('common.error'));
  };

  return (
    <form className="pos-card p-3 mt-3" onSubmit={save} aria-label={t('dueSettings.title')}>
      <h2 className="h5">{t('dueSettings.title')}</h2>
      <div className="form-check form-switch mb-2">
        <input id="due-enabled" className="form-check-input" type="checkbox" role="switch" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <label htmlFor="due-enabled" className="form-check-label">{t('dueSettings.enabled')}</label>
      </div>
      <label htmlFor="due-max" className="form-label">{t('dueSettings.max')}</label>
      <div className="d-flex gap-2 align-items-start flex-wrap">
        <input id="due-max" className="form-control" style={{ maxWidth: 160 }} inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
        <button type="submit" className="btn btn-outline-primary px-3">{t('dueSettings.save')}</button>
      </div>
      <p className="pos-hint mb-0 mt-2">{t('dueSettings.hint')}</p>
      {error && <div className="text-danger" role="alert">{error}</div>}
    </form>
  );
}
