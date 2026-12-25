import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { readErrors, send } from '../ui/forms';
import { formatMoney } from '../ui/format';

// KHFIX1 (owner, 24 Dec 2026): takes back a khata payment that was typed wrong. It asks for the reason in the line itself, because the khata
// of the customer is a window already.
export default function RetailKhataTakeBack({ entry, onDone }) {
  const t = useT();
  const { showToast } = useToast();
  const [reason, setReason] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = `khata-back-${entry.id}`;

  const save = async () => {
    if (!reason.trim()) return setError(t('retail.khata.back.reasonNeeded'));
    setBusy(true);
    setError('');
    try {
      const res = await send(`/api/retail/khata/payments/${entry.id}/take-back`, 'POST', { reason: reason.trim() });
      if (!res.ok) return setError((await readErrors(res)).general || t('common.error'));
      showToast(t('retail.khata.back.done'));
      return onDone();
    } catch {
      return setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  if (reason === null) {
    return (
      <button type="button" className="btn btn-outline-secondary btn-sm px-2" aria-label={t('retail.khata.back.of', { amount: formatMoney(entry.amount) })} onClick={() => setReason('')}>
        {t('retail.khata.back.button')}
      </button>
    );
  }
  return (
    <div className="d-flex flex-wrap gap-2 justify-content-end align-items-end">
      <div>
        <label htmlFor={id} className="form-label small mb-1">{t('retail.khata.back.reason')}</label>
        <input id={id} className="form-control form-control-sm" maxLength={80} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
      </div>
      <button type="button" className="btn btn-danger btn-sm px-2" disabled={busy} onClick={save}>{t('retail.khata.back.yes')}</button>
      <button type="button" className="btn btn-outline-secondary btn-sm px-2" onClick={() => setReason(null)}>{t('common.cancel')}</button>
      {error && <div className="w-100 text-danger small" role="alert">{error}</div>}
    </div>
  );
}
