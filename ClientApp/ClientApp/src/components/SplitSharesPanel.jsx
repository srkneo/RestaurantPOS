import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import Icon from '../ui/Icon';

// SPLIT2b (Mahesh, 13 Dec 2026): split what is due on the bill equally or by percent. The server works out the shares
// (GET /api/bills/{id}/shares); each share is paid as a normal cash or UPI payment and the bill is Paid when all are paid.
// The share slip is a plain note for the guest, not a tax invoice.

// "60,40" -> { list: [60, 40] }, or { error } with the i18n key to show.
export function percentList(text) {
  const parts = String(text ?? '').split(',').map((p) => p.trim());
  if (parts.some((p) => !/^\d+$/.test(p))) return { error: 'split.percentBad' };
  const list = parts.map(Number);
  if (list.length < 2 || list.length > 10) return { error: 'split.percentCount' };
  if (list.some((n) => n <= 0)) return { error: 'split.percentBad' };
  const sum = list.reduce((a, b) => a + b, 0);
  if (sum !== 100) return { error: 'split.percentNot100', sum };
  return { list };
}

export function sharesTotal(shares) {
  return Math.round((shares ?? []).reduce((a, s) => a + Number(s.amount), 0) * 100) / 100;
}

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function openShareSlip(bill, share, t) {
  const win = window.open('', '_blank', 'width=320,height=480');
  if (!win) return false;
  const title = t('split.slipTitle', { n: share.number, of: share.of, number: bill.invoiceNumber });
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title>`
    + '<style>body{font-family:monospace;width:58mm;margin:0 auto;padding:8px}h1{font-size:14px;margin:0 0 6px}p{margin:4px 0}</style></head><body>'
    + `<h1>${escape(bill.store?.restaurantName ?? '')}</h1><p>${escape(title)}</p><p><strong>${escape(formatMoney(share.amount))}</strong></p>`
    + `<p>${escape(t('split.notInvoice'))}</p></body></html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}

export default function SplitSharesPanel({ bill, busy, onPaid, onConflict }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('equal');
  const [people, setPeople] = useState('2');
  const [percents, setPercents] = useState('50,50');
  const [shares, setShares] = useState(null);
  const [paid, setPaid] = useState([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const show = async () => {
    setError('');
    let query;
    if (mode === 'equal') {
      const n = Number(people);
      if (!Number.isInteger(n) || n < 2 || n > 20) { setError(t('split.peopleRange')); return; }
      query = `parts=${n}`;
    } else {
      const parsed = percentList(percents);
      if (parsed.error) { setError(t(parsed.error, { sum: parsed.sum })); return; }
      query = `percents=${parsed.list.join(',')}`;
    }
    setWorking(true);
    const res = await fetch(`/api/bills/${bill.id}/shares?${query}`).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setWorking(false);
    if (!res?.ok) { setError(data.message || t('common.error')); return; }
    setShares(data.shares ?? []);
    setPaid([]);
  };

  const pay = async (share, method) => {
    setError('');
    setWorking(true);
    const res = await fetch(`/api/bills/${bill.id}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, amount: Number(share.amount), tendered: method === 'Cash' ? Number(share.amount) : null, reference: null, version: bill.version }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setWorking(false);
    if (res?.ok) {
      setPaid((list) => [...list, share.number]);
      onPaid?.(data);
    } else if (res?.status === 409) {
      setError(t('pos.conflict'));
      onConflict?.();
    } else {
      setError(data.message || t('common.error'));
    }
  };

  const slip = (share) => {
    if (!openShareSlip(bill, share, t)) setError(t('split.slipBlocked'));
  };

  if (!open) {
    return (
      <button type="button" className="btn btn-outline-secondary btn-sm align-self-start" data-testid="bill-split" onClick={() => setOpen(true)}>
        <Icon name="people-group" className="me-1" />{t('split.button')}
      </button>
    );
  }

  const disabled = busy || working;
  return (
    <div className="pos-bill-split d-flex flex-column gap-2" data-testid="bill-split-panel">
      <div className="pos-bill-choices" role="group" aria-label={t('split.button')}>
        <button type="button" className="pos-chip" aria-pressed={mode === 'equal'} onClick={() => { setMode('equal'); setShares(null); }}>{t('split.equal')}</button>
        <button type="button" className="pos-chip" aria-pressed={mode === 'percent'} onClick={() => { setMode('percent'); setShares(null); }}>{t('split.percent')}</button>
        <button type="button" className="btn btn-link btn-sm ms-auto" onClick={() => { setOpen(false); setShares(null); setError(''); }}>{t('split.close')}</button>
      </div>
      <div className="d-flex gap-2 align-items-end">
        {mode === 'equal' ? (
          <div className="flex-grow-1">
            <label htmlFor="split-people" className="form-label">{t('split.people')}</label>
            <input id="split-people" className="form-control" inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value)} />
          </div>
        ) : (
          <div className="flex-grow-1">
            <label htmlFor="split-percents" className="form-label">{t('split.percents')}</label>
            <input id="split-percents" className="form-control" autoComplete="off" value={percents} onChange={(e) => setPercents(e.target.value)} />
          </div>
        )}
        <button type="button" className="btn btn-outline-primary" data-testid="split-show" disabled={disabled} onClick={show}>{t('split.show')}</button>
      </div>
      {error && <p className="text-danger mb-0" role="alert">{error}</p>}
      {shares && (
        <>
          <ul className="list-unstyled mb-0 d-flex flex-column gap-2">
            {shares.map((s) => {
              const done = paid.includes(s.number);
              const label = s.percent != null
                ? t('split.sharePercent', { n: s.number, of: s.of, percent: s.percent, amount: formatMoney(s.amount) })
                : t('split.share', { n: s.number, of: s.of, amount: formatMoney(s.amount) });
              return (
                <li key={s.number} className="d-flex flex-wrap gap-2 align-items-center" data-testid={`split-share-${s.number}`} data-amount={s.amount}>
                  <span className="pos-split-label">{label}</span>
                  {done ? <span className="badge text-bg-success">{t('split.paid')}</span> : (
                    <>
                      <button type="button" className="btn btn-outline-success btn-sm" data-testid={`split-cash-${s.number}`} disabled={disabled} onClick={() => pay(s, 'Cash')}>{t('split.cash')}</button>
                      <button type="button" className="btn btn-outline-success btn-sm" data-testid={`split-upi-${s.number}`} disabled={disabled} onClick={() => pay(s, 'Upi')}>{t('split.upi')}</button>
                    </>
                  )}
                  <button type="button" className="btn btn-outline-secondary btn-sm" data-testid={`split-slip-${s.number}`} aria-label={`${t('split.slip')} ${s.number}`} title={`${t('split.slip')} ${s.number}`} onClick={() => slip(s)}>
                    <Icon name="print" />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="pos-hint mb-0" data-testid="split-total">{t('split.total', { amount: formatMoney(sharesTotal(shares)) })}</p>
        </>
      )}
    </div>
  );
}
