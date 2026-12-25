import React, { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import DialogHeader from '../ui/DialogHeader';
import { focusBack } from '../ui/focusBack';
import { formatMoney } from '../ui/format';

// FIND1 (owner, 24 Dec 2026): an old bill of any day by its number or the guest's mobile number. onOpen(orderId) shows the bill.
export default function FindBill({ onOpen, onClose }) {
  const t = useT();
  const input = useRef(null);
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const back = focusBack();
    input.current?.focus();
    return back;
  }, []);

  const find = async (e) => {
    e.preventDefault();
    if (!text.trim()) return setError(t('findBill.empty'));
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/bills/find?q=${encodeURIComponent(text.trim())}`);
      const data = await res.json().catch(() => null);
      return res.ok ? setFound(data) : setError(data?.message || t('common.error'));
    } catch {
      return setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <div className="pos-dialog" role="dialog" aria-modal="true" aria-labelledby="find-bill-title" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <DialogHeader id="find-bill-title" title={t('findBill.title')} onClose={onClose} />
        <form className="d-flex gap-2 align-items-end mb-3" onSubmit={find}>
          <div className="flex-grow-1">
            <label htmlFor="find-bill-text" className="form-label">{t('findBill.label')}</label>
            <input ref={input} id="find-bill-text" className="form-control" autoComplete="off" maxLength={24} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary px-3" disabled={busy}>{t('findBill.find')}</button>
        </form>
        {error && <p className="text-danger" role="alert">{error}</p>}
        {found?.length === 0 && <p className="mb-0" role="status">{t('findBill.none')}</p>}
        {found?.length > 0 && (
          <ul className="list-group" aria-label={t('findBill.title')}>
            {found.map((b) => (
              <li key={b.id} className="list-group-item d-flex flex-wrap align-items-center gap-2">
                <span className="me-auto"><strong>{b.invoiceNumber}</strong> · {b.businessDate.split('-').reverse().join('-')} · {formatMoney(b.total)}
                  {(b.customerName || b.customerPhone) && <><br /><small>{[b.customerName, b.customerPhone].filter(Boolean).join(' · ')}</small></>}</span>
                {b.status === 'Void' ? <span className="badge text-bg-secondary">{t('print.void')}</span> : (
                  <button type="button" className="btn btn-outline-primary btn-sm px-3" aria-label={t('findBill.openOf', { number: b.invoiceNumber })} onClick={() => onOpen(b.orderId)}>{t('findBill.open')}</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
