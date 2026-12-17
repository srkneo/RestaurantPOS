import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useCapabilities } from '../CapabilityContext';
import { send } from '../ui/forms';

// ADV1b (Mahesh, 13 Dec 2026), owner: turn advance orders on, and how long before its time an order reaches the kitchen.
export default function AdvanceSettingsCard() {
  const t = useT();
  const { showToast } = useToast();
  const { has } = useCapabilities();
  const allowed = has('advance-orders');
  const [enabled, setEnabled] = useState(false);
  const [lead, setLead] = useState('60');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!allowed) return undefined;
    let alive = true;
    fetch('/api/advance-orders/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (alive && data) { setEnabled(Boolean(data.advanceOrdersEnabled)); setLead(String(data.advanceLeadMinutes)); }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [allowed]);

  if (!allowed) return null;

  const save = async (e) => {
    e.preventDefault();
    const minutes = Number(lead);
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 1440) { setError(t('advanceSettings.invalid')); return; }
    setError('');
    const res = await send('/api/advance-orders/settings', 'PUT', { advanceOrdersEnabled: enabled, advanceLeadMinutes: minutes }).catch(() => null);
    if (res?.ok) showToast(t('advanceSettings.saved'));
    else setError((await res?.json().catch(() => null))?.message || t('common.error'));
  };

  return (
    <form className="pos-card p-3 mt-3" onSubmit={save} aria-label={t('advanceSettings.title')}>
      <h2 className="h5">{t('advanceSettings.title')}</h2>
      <div className="form-check form-switch mb-2">
        <input id="advance-enabled" className="form-check-input" type="checkbox" role="switch" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <label htmlFor="advance-enabled" className="form-check-label">{t('advanceSettings.enabled')}</label>
      </div>
      <label htmlFor="advance-lead" className="form-label">{t('advanceSettings.lead')}</label>
      <div className="d-flex gap-2 align-items-start flex-wrap">
        <input id="advance-lead" className="form-control" style={{ maxWidth: 160 }} inputMode="numeric" value={lead} onChange={(e) => setLead(e.target.value)} />
        <button type="submit" className="btn btn-outline-primary px-3">{t('advanceSettings.save')}</button>
      </div>
      <p className="pos-hint mb-0 mt-2">{t('advanceSettings.hint')}</p>
      {error && <div className="text-danger" role="alert">{error}</div>}
    </form>
  );
}
