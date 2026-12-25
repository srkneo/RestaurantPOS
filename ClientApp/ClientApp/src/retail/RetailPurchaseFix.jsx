import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { readErrors, send } from '../ui/forms';

// The entry form filled in from a saved bill.
export const formOf = (bill) => ({ supplier: bill.supplier, billNo: bill.billNo, billDate: String(bill.billDate).slice(0, 10), note: bill.note ?? '' });
export const lineOf = (l) => ({
  productId: l.productId, name: l.name, unit: l.unit, quantity: String(l.quantity), costPrice: String(l.costPrice),
  mrp: l.mrp == null ? '' : String(l.mrp), batchNo: l.batchNo ?? '', expiryDate: l.expiryDate ?? '',
});

// SUPFIX1 (owner, 24 Dec 2026): "This bill is wrong" on a saved supplier bill. It is cancelled with a reason and opens again to be typed right.
export default function RetailPurchaseFix({ bill, onCancelled }) {
  const t = useT();
  const { showToast } = useToast();
  const [reason, setReason] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (bill.cancelReason) return <p className="text-body-secondary mt-2 mb-0">{t('retail.purchases.fix.was', { name: bill.cancelledBy ?? '', reason: bill.cancelReason })}</p>;
  if (bill.orderId) return null;
  if (reason === null) {
    return <div className="mt-2"><button type="button" className="btn btn-outline-danger btn-sm px-3" onClick={() => setReason('')}>{t('retail.purchases.fix.button')}</button></div>;
  }

  const save = async () => {
    if (!reason.trim()) return setError(t('retail.purchases.fix.reasonNeeded'));
    setBusy(true);
    setError('');
    try {
      const res = await send(`/api/retail/purchases/${bill.id}/cancel`, 'POST', { reason: reason.trim() });
      if (!res.ok) return setError((await readErrors(res)).general || t('common.error'));
      showToast(t('retail.purchases.fix.done'));
      return onCancelled(bill);
    } catch {
      return setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-top mt-3 pt-3">
      <p>{t('retail.purchases.fix.text')}</p>
      <label htmlFor="purchase-fix-reason" className="form-label">{t('retail.purchases.fix.reason')}</label>
      <div className="d-flex flex-wrap gap-2">
        <input id="purchase-fix-reason" className="form-control w-auto flex-grow-1" maxLength={80} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
        <button type="button" className="btn btn-danger px-3" disabled={busy} onClick={save}>{t('retail.purchases.fix.yes')}</button>
        <button type="button" className="btn btn-outline-secondary px-3" onClick={() => setReason(null)}>{t('common.cancel')}</button>
      </div>
      {error && <div className="text-danger mt-1" role="alert">{error}</div>}
    </div>
  );
}
