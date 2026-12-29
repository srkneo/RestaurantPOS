import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import { send } from '../ui/forms';
import Icon from '../ui/Icon';

// DUE1b (Mahesh, 13 Dec 2026): put an unpaid bill on due (pay later) for a regular guest. The guest is found by phone,
// or added with their consent. Above the outlet's limit a cashier types a manager PIN; managers and the owner need none.
export default function DuePanel({ bill, due, isApprover, onDone, onCancel }) {
  const t = useT();
  const [phone, setPhone] = useState(bill.customerPhone ?? '');
  const [found, setFound] = useState(null);
  const [guest, setGuest] = useState(null);
  const [name, setName] = useState(bill.customerName ?? '');
  const [consent, setConsent] = useState(false);
  const [pin, setPin] = useState('');
  const [needPin, setNeedPin] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const find = async () => {
    const text = phone.trim();
    if (!text) { setError(t('due.phoneNeeded')); return; }
    setError('');
    setGuest(null);
    try {
      const res = await fetch(`/api/customers?search=${encodeURIComponent(text)}`);
      setFound(res.ok ? await res.json() : []);
    } catch {
      setError(t('common.error'));
    }
  };

  const addGuest = async () => {
    if (!name.trim()) { setError(t('due.nameNeeded')); return; }
    if (!consent) { setError(t('due.consentNeeded')); return; }
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/customers', 'POST', { name: name.trim(), phone: phone.trim(), consent: true });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message || Object.values(data.errors ?? {}).flat()[0] || t('common.error')); return; }
      setGuest(data);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!guest) { setError(t('due.pickGuest')); return; }
    if (needPin && !isApprover && !pin.trim()) { setError(t('approval.pinRequired')); return; }
    setBusy(true);
    setError('');
    try {
      const res = await send(`/api/bills/${bill.id}/due`, 'POST', {
        customerId: guest.id, version: bill.version, ...(needPin && !isApprover ? { approverPin: pin.trim() } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { onDone(data); return; }
      if (res.status === 403 && (data.code === 'pin-required' || data.code === 'wrong-pin')) setNeedPin(true);
      setError(data.message || t('common.error'));
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border rounded p-2 d-flex flex-column gap-2" aria-labelledby="due-title" data-testid="due-panel">
      <h3 id="due-title" className="h6 mb-0"><Icon name="book-open" className="me-1" />{t('due.title', { amount: formatMoney(due) })}</h3>
      <div className="form-text mt-0">{t('due.help')}</div>
      <div className="d-flex gap-2 align-items-end">
        <div className="flex-grow-1">
          <label htmlFor="due-phone" className="form-label">{t('due.phone')}</label>
          <input id="due-phone" className="form-control" inputMode="tel" autoComplete="off" maxLength={15} value={phone}
            onChange={(e) => { setPhone(e.target.value); setFound(null); setGuest(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
        </div>
        <button type="button" className="btn btn-outline-secondary" onClick={find}>{t('due.find')}</button>
      </div>
      {found != null && found.length > 0 && (
        <ul className="list-unstyled mb-0" aria-label={t('due.guests')}>
          {found.map((c) => (
            <li key={c.id}>
              <label className="d-flex align-items-center gap-2">
                <input type="radio" name="due-guest" checked={guest?.id === c.id} onChange={() => setGuest(c)} />
                <span>{c.name} · {c.phone}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {found != null && found.length === 0 && !guest && (
        <div className="d-flex flex-column gap-2" data-testid="due-add-guest">
          <div className="small">{t('due.notFound')}</div>
          <div>
            <label htmlFor="due-name" className="form-label">{t('due.name')}</label>
            <input id="due-name" className="form-control" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <label className="d-flex align-items-center gap-2">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            {t('due.consent')}
          </label>
          <button type="button" className="btn btn-outline-primary align-self-start" disabled={busy} onClick={addGuest}>{t('due.addGuest')}</button>
        </div>
      )}
      {guest && <div className="small" data-testid="due-chosen">{t('due.chosen', { name: guest.name })}</div>}
      {needPin && !isApprover && (
        <div>
          <label htmlFor="due-pin" className="form-label">{t('approval.pin')}</label>
          <input id="due-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} className="form-control"
            style={{ WebkitTextSecurity: 'disc' }} data-lpignore="true" data-1p-ignore="true" value={pin} onChange={(e) => setPin(e.target.value)} />
        </div>
      )}
      {error && <div className="alert alert-danger py-2 mb-0" role="alert">{error}</div>}
      <div className="d-flex gap-2 justify-content-end">
        <button type="button" className="btn btn-outline-secondary" onClick={onCancel}>{t('common.cancel')}</button>
        <button type="button" className="btn btn-primary" disabled={busy || !guest} onClick={save}>{t('due.save')}</button>
      </div>
    </section>
  );
}
