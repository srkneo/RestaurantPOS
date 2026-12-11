import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';

// GST1a2: the customer's GST details on an unpaid bill (PUT /api/bills/{id}/buyer, GST1a1): GSTIN for a B2B bill, name
// and address. A GST bill of Rs 50,000 or more takes no payment until the name and address are on it (needsBuyerDetails),
// so the form opens by itself with that message. A paid bill only shows who it was billed to (a change = credit note).
export const GSTIN_PATTERN = /^[0-3]\d[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export default function BuyerGstForm({ bill, busy = false, onSaved }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [gstin, setGstin] = useState(bill.buyerGstin ?? '');
  const [name, setName] = useState(bill.customerName ?? '');
  const [address, setAddress] = useState(bill.buyerAddress ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const unpaid = bill.status === 'Unpaid';
  const mustFill = Boolean(bill.needsBuyerDetails);
  const showForm = unpaid && (open || mustFill);
  const hasBuyer = Boolean(bill.buyerGstin || bill.buyerAddress);

  const save = async (e) => {
    e.preventDefault();
    const cleanGstin = gstin.trim().toUpperCase();
    const cleanName = name.trim();
    const cleanAddress = address.trim();
    if (cleanGstin && !GSTIN_PATTERN.test(cleanGstin)) { setError(t('bill.buyer.badGstin')); return; }
    if (cleanGstin && (!cleanName || !cleanAddress)) { setError(t('bill.buyer.needNameAddress')); return; }
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/bills/${bill.id}/buyer`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gstin: cleanGstin || null, name: cleanName || null, address: cleanAddress || null, version: bill.version }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setOpen(false);
        onSaved?.(data);
      } else {
        setError(res.status === 409 ? t('pos.conflict') : (data.message || t('common.error')));
      }
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    setOpen(false);
    setError('');
  };

  if (!unpaid && !hasBuyer) return null;

  return (
    <div className="pos-bill-buyer d-flex flex-column gap-2">
      {hasBuyer && !showForm && (
        <p className="pos-hint mb-0">
          <span>{t('bill.buyer.billedTo', { name: bill.customerName ?? '' })}</span>
          {bill.buyerGstin && <span>{` · GSTIN ${bill.buyerGstin}`}</span>}
        </p>
      )}
      {unpaid && !showForm && (
        <button type="button" className="btn btn-link px-0 align-self-start" onClick={() => setOpen(true)}>
          {hasBuyer ? t('bill.buyer.change') : t('bill.buyer.open')}
        </button>
      )}
      {showForm && (
        <form className="d-flex flex-column gap-2" onSubmit={save} aria-label={t('bill.buyer.title')}>
          {mustFill && <p className="text-warning-emphasis mb-0" role="status">{t('bill.buyer.largeBill')}</p>}
          <div>
            <label htmlFor="bill-buyer-gstin" className="form-label">{t('bill.buyer.gstin')}</label>
            <input id="bill-buyer-gstin" className="form-control" autoComplete="off" maxLength={15} value={gstin}
              onChange={(e) => { setGstin(e.target.value); setError(''); }} />
          </div>
          <div>
            <label htmlFor="bill-buyer-name" className="form-label">{t('bill.buyer.name')}</label>
            <input id="bill-buyer-name" className="form-control" autoComplete="off" maxLength={100} value={name}
              onChange={(e) => { setName(e.target.value); setError(''); }} />
          </div>
          <div>
            <label htmlFor="bill-buyer-address" className="form-label">{t('bill.buyer.address')}</label>
            <input id="bill-buyer-address" className="form-control" autoComplete="off" maxLength={300} value={address}
              onChange={(e) => { setAddress(e.target.value); setError(''); }} />
          </div>
          {error && <p className="text-danger mb-0" role="alert">{error}</p>}
          <div className="d-flex gap-2">
            <button type="submit" className="btn btn-outline-primary" disabled={busy || saving}>{t('bill.buyer.save')}</button>
            {!mustFill && <button type="button" className="btn btn-outline-secondary" onClick={cancel}>{t('common.cancel')}</button>}
          </div>
        </form>
      )}
    </div>
  );
}
