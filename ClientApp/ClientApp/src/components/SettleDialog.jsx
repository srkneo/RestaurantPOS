import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import { useCapabilities } from '../CapabilityContext';
import DialogHeader from '../ui/DialogHeader';
import StateMessage from '../ui/StateMessage';
import { formatMoney } from '../ui/format';
import DuePanel from './DuePanel';

// SETTLE1 (billing gaps, spec 24): settle a printed bill in one small window from the table view or the delivery list.
// It shows what is due, takes Cash (with change) or UPI, an optional tip, and uses the same payment and tip endpoints
// as the bill window. Pay later (due) opens the DUE1b panel when the owner has turned it on.
const APPROVER_ROLES = ['manager', 'admin'];

function amountOf(text) {
  const clean = String(text ?? '').trim().replace(/,/g, '');
  if (clean === '') return NaN;
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

export default function SettleDialog({ orderId, onClose, onSettled }) {
  const t = useT();
  const { showToast } = useToast();
  const { has } = useCapabilities();
  const auth = useAuth();
  const isApprover = (auth?.user?.roles ?? []).some((r) => APPROVER_ROLES.includes(r));
  const [state, setState] = useState('loading'); // loading | ready | nobill | error
  const [bill, setBill] = useState(null);
  const [method, setMethod] = useState('Cash');
  const [given, setGiven] = useState('');
  const [tip, setTip] = useState('');
  const [dueOpen, setDueOpen] = useState(false);
  const [dueOn, setDueOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!orderId) return;
    setState('loading');
    try {
      const res = await fetch(`/api/orders/${orderId}/bill`);
      if (res.status === 404) { setState('nobill'); return; }
      if (!res.ok) { setState('error'); return; }
      setBill(await res.json());
      setState('ready');
    } catch {
      setState('error');
    }
  }, [orderId]);

  useEffect(() => {
    setGiven('');
    setTip('');
    setError('');
    setMethod('Cash');
    setDueOpen(false);
    load();
  }, [load]);

  const dueAllowed = has('due');
  useEffect(() => {
    if (!orderId || !dueAllowed) { setDueOn(false); return; }
    fetch('/api/dues/settings').then((r) => (r.ok ? r.json() : null)).then((s) => setDueOn(!!s?.dueEnabled)).catch(() => setDueOn(false));
  }, [orderId, dueAllowed]);

  useEffect(() => {
    if (!orderId) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [orderId, onClose]);

  if (!orderId) return null;

  const due = bill ? Number(bill.amountDue) : 0;
  const tipsOn = has('tips');
  const givenValue = amountOf(given);
  const cashGiven = method === 'Cash' && given.trim() !== '';
  const givenTooLow = cashGiven && (Number.isNaN(givenValue) || givenValue < due);
  const change = method === 'Cash' && cashGiven && !givenTooLow ? Math.round((givenValue - due) * 100) / 100 : 0;
  const tipValue = amountOf(tip);
  const tipBad = tipsOn && tip.trim() !== '' && (Number.isNaN(tipValue) || tipValue <= 0);
  // SETTLE2: a tip of more than half the bill is most likely the bill money typed in Tip: warn and ask first.
  const bigTip = tipsOn && tip.trim() !== '' && !tipBad && tipValue > due / 2;
  const tipOk = () => !bigTip || window.confirm(t('settle.bigTip', { tip: formatMoney(tipValue), due: formatMoney(due) }));
  const paid = bill && bill.status !== 'Unpaid';
  const canSettle = state === 'ready' && !paid && due > 0 && !givenTooLow && !tipBad && !busy;

  const finish = (data) => {
    showToast(t('bill.paidToast', { number: data.invoiceNumber }));
    onSettled?.();
    onClose?.();
  };

  // SETTLE2 (Mahesh, 18 Dec 2026): the guest paid exactly: one tap, like Paid in cash / Paid by UPI in the bill window.
  const canExact = state === 'ready' && !paid && due > 0 && !tipBad && !busy;
  const payExact = async (m) => {
    if (!canExact || !tipOk()) return;
    setBusy(true);
    setError('');
    try {
      const { res, data } = await postJson(`/api/bills/${bill.id}/payments`, {
        method: m, amount: due, tendered: m === 'Cash' ? due : null, reference: null, version: bill.version,
      });
      if (res.status === 409) { setError(t('pos.conflict')); await load(); return; }
      if (!res.ok) { setError(data.message || t('common.error')); return; }
      if (tipsOn && tip.trim() !== '') {
        const tipRes = await postJson(`/api/bills/${bill.id}/tips`, { method: m, amount: tipValue, waiterName: null });
        if (!tipRes.res.ok) showToast(tipRes.data.message || t('settle.tipFailed'), 'error');
      }
      finish(data);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const settle = async (e) => {
    e?.preventDefault();
    if (!canSettle) return;
    if (!tipOk()) return;
    setBusy(true);
    setError('');
    try {
      const { res, data } = await postJson(`/api/bills/${bill.id}/payments`, {
        method,
        amount: due,
        tendered: method === 'Cash' ? (cashGiven ? givenValue : due) : null,
        reference: null,
        version: bill.version,
      });
      if (res.status === 409) { setError(t('pos.conflict')); await load(); return; }
      if (!res.ok) { setError(data.message || t('common.error')); return; }
      if (tipsOn && tip.trim() !== '') {
        const tipRes = await postJson(`/api/bills/${bill.id}/tips`, { method, amount: tipValue, waiterName: null });
        if (!tipRes.res.ok) showToast(tipRes.data.message || t('settle.tipFailed'), 'error');
      }
      finish(data);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <form className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="settle-title"
        onClick={(e) => e.stopPropagation()} onSubmit={settle}>
        <DialogHeader id="settle-title" onClose={onClose} title={t('settle.title')} />
        {state === 'loading' && <StateMessage kind="loading" />}
        {state === 'error' && <StateMessage kind="error" onRetry={load} />}
        {state === 'nobill' && <p className="mb-0" data-testid="settle-nobill">{t('settle.noBill')}</p>}
        {state === 'ready' && paid && <p className="mb-0" data-testid="settle-paid">{t('settle.alreadyPaid')}</p>}
        {state === 'ready' && !paid && dueOpen && (
          <DuePanel bill={bill} due={due} isApprover={isApprover}
            onDone={() => { showToast(t('due.done')); onSettled?.(); onClose?.(); }} onCancel={() => setDueOpen(false)} />
        )}
        {state === 'ready' && !paid && !dueOpen && (
          <>
            <p className="fs-4 fw-bold mb-0" data-testid="settle-due">{t('settle.due', { amount: formatMoney(due) })}</p>
            <div className="d-flex gap-2 flex-wrap">
              <button type="button" className="btn btn-outline-success" disabled={!canExact} onClick={() => payExact('Cash')}>
                {t('bill.exactCash', { amount: formatMoney(due) })}
              </button>
              <button type="button" className="btn btn-outline-success" disabled={!canExact} onClick={() => payExact('Upi')}>
                {t('bill.exactUpi', { amount: formatMoney(due) })}
              </button>
            </div>
            <div className="btn-group" role="group" aria-label={t('settle.method')}>
              {['Cash', 'Upi'].map((m) => (
                <button key={m} type="button" className={`btn ${method === m ? 'btn-primary' : 'btn-outline-primary'}`} aria-pressed={method === m}
                  onClick={() => setMethod(m)}>{t(`bill.method.${m}`)}</button>
              ))}
            </div>
            {method === 'Cash' && (
              <div>
                <label htmlFor="settle-given" className="form-label">{t('bill.tendered')}</label>
                <input id="settle-given" className="form-control" inputMode="decimal" autoComplete="off" value={given}
                  placeholder={formatMoney(due)} onChange={(e) => setGiven(e.target.value)} />
                {givenTooLow && <p className="text-danger small mb-0" role="alert">{t('bill.cashTooLow')}</p>}
                {change > 0 && <p className="pos-bill-change mb-0" data-testid="settle-change">{t('bill.change', { amount: formatMoney(change) })}</p>}
              </div>
            )}
            {tipsOn && (
              <div>
                <label htmlFor="settle-tip" className="form-label">{t('tips.amount')}</label>
                <input id="settle-tip" className="form-control" inputMode="decimal" autoComplete="off" value={tip} onChange={(e) => setTip(e.target.value)} />
                {tipBad && <p className="text-danger small mb-0" role="alert">{t('tips.badAmount')}</p>}
                {bigTip && <p className="text-warning-emphasis small mb-0" data-testid="settle-bigtip">{t('settle.bigTipHint', { tip: formatMoney(tipValue) })}</p>}
              </div>
            )}
            {error && <div className="alert alert-danger mb-0" role="alert">{error}</div>}
            <div className="d-flex gap-2 justify-content-end flex-wrap">
              {dueOn && (
                <button type="button" className="btn btn-outline-secondary" onClick={() => setDueOpen(true)}>{t('due.button')}</button>
              )}
              <button type="submit" className="btn btn-success px-4" disabled={!canSettle}>{t('settle.settle')}</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
