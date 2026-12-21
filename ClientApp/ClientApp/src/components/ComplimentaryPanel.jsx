import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import Icon from '../ui/Icon';

// COMP1b (Mahesh, 13 Dec 2026): make dishes of this order, or the whole order, complimentary from the bill window.
export const COMP_REASON_MIN = 3;
export const COMP_REASON_MAX = 100;

// Owner, manager and cashier (with a manager PIN); a waiter never.
export const canComplimentary = (roles = []) => ['admin', 'manager', 'cashier'].some((r) => roles.includes(r));

// Returns null when fine, else the text key of the problem.
export function checkComplimentary({ itemIds = [], wholeOrder = false, reason = '', pin = '' }, needsPin) {
  if (!wholeOrder && itemIds.length === 0) return 'comp.pickItems';
  const text = String(reason).trim();
  if (text.length < COMP_REASON_MIN || text.length > COMP_REASON_MAX) return 'comp.badReason';
  if (needsPin && !String(pin).trim()) return 'approval.pinRequired';
  return null;
}

export default function ComplimentaryPanel({ orderId, needsPin, onDone, onCancel }) {
  const t = useT();
  const [items, setItems] = useState(null);
  const [picked, setPicked] = useState([]);
  const [wholeOrder, setWholeOrder] = useState(false);
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/orders/${orderId}`);
        const order = res.ok ? await res.json() : null;
        if (active) setItems(order?.items ?? []);
      } catch {
        if (active) setItems([]);
      }
    })();
    return () => { active = false; };
  }, [orderId]);

  const toggle = (id) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const save = async () => {
    const problem = checkComplimentary({ itemIds: picked, wholeOrder, reason, pin }, needsPin);
    if (problem) { setError(t(problem)); return; }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/orders/${orderId}/complimentary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIds: wholeOrder ? null : picked, wholeOrder, reason: reason.trim(), ...(needsPin ? { approverPin: pin.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message || t('common.error')); return; }
      onDone(data);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border rounded p-2 d-flex flex-column gap-2" aria-labelledby="comp-title" data-testid="comp-panel">
      <h3 id="comp-title" className="h6 mb-0"><Icon name="gift" className="me-1" />{t('comp.title')}</h3>
      <div className="form-text mt-0">{t('comp.help')}</div>
      {items == null && <div className="small">{t('common.loading')}</div>}
      {items != null && (
        <ul className="list-unstyled mb-0">
          {items.map((i) => (
            <li key={i.id}>
              <label className="d-flex align-items-center gap-2">
                <input type="checkbox" data-testid={`comp-item-${i.id}`} disabled={wholeOrder || i.complimentary}
                  checked={wholeOrder || i.complimentary || picked.includes(i.id)} onChange={() => toggle(i.id)} />
                <span className="flex-grow-1">{i.quantity} × {i.itemName}</span>
                {i.complimentary
                  ? <span><s className="text-body-secondary me-1">{formatMoney(i.unitPrice * i.quantity)}</s><span className="badge text-bg-success">{t('comp.free')}</span></span>
                  : <span>{formatMoney(i.unitPrice * i.quantity)}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
      <label className="d-flex align-items-center gap-2">
        <input type="checkbox" data-testid="comp-whole" checked={wholeOrder} onChange={(e) => setWholeOrder(e.target.checked)} />
        {t('comp.whole')}
      </label>
      <div>
        <label htmlFor="comp-reason" className="form-label">{t('comp.reason')}</label>
        {/* BILLUI2: an old error goes away as soon as the reason is typed */}
        <input id="comp-reason" className="form-control" maxLength={COMP_REASON_MAX} value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} />
      </div>
      {needsPin && (
        <div>
          <label htmlFor="comp-pin" className="form-label">{t('approval.pin')}</label>
          <input id="comp-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} className="form-control"
            style={{ WebkitTextSecurity: 'disc' }} data-lpignore="true" data-1p-ignore="true" value={pin} onChange={(e) => setPin(e.target.value)} />
        </div>
      )}
      {error && <div className="alert alert-danger py-2 mb-0" role="alert">{error}</div>}
      <div className="d-flex gap-2 justify-content-end">
        <button type="button" className="btn btn-outline-secondary" onClick={onCancel}>{t('common.cancel')}</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{t('comp.save')}</button>
      </div>
    </section>
  );
}
