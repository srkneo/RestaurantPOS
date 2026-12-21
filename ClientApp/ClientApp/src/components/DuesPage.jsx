import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { formatMoney } from '../ui/format';
import Icon from '../ui/Icon';
import { send } from '../ui/forms';
import StateMessage from '../ui/StateMessage';

// DUE1b (Mahesh, 13 Dec 2026): guests who owe money on due bills, oldest first. Open a guest to collect a bill in full
// or in part, in cash or UPI, with the normal bill payments.
const METHODS = ['Cash', 'Upi'];

export function dateOf(iso) {
  return iso ? new Date(iso).toLocaleDateString() : '';
}

function CollectRow({ bill, onCollected }) {
  const t = useT();
  const [amount, setAmount] = useState(String(bill.due));
  const [method, setMethod] = useState('Cash');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const collect = async () => {
    const value = Number(amount);
    if (!(value > 0) || value > Number(bill.due)) { setError(t('dues.badAmount', { due: formatMoney(bill.due) })); return; }
    setBusy(true);
    setError('');
    try {
      const res = await send(`/api/bills/${bill.billId}/payments`, 'POST', { method, amount: value, version: bill.version });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message || t('common.error')); return; }
      onCollected(data);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const id = `dues-amount-${bill.billId}`;
  return (
    <li className="pos-card p-2 d-flex flex-column gap-2" data-testid={`dues-bill-${bill.billId}`}>
      <div className="d-flex justify-content-between flex-wrap gap-2">
        <span>{bill.invoiceNumber} · {dateOf(bill.dueAt)}</span>
        <span>{t('dues.billLine', { total: formatMoney(bill.total), due: formatMoney(bill.due) })}</span>
      </div>
      <div className="d-flex gap-2 align-items-end flex-wrap">
        <div>
          <label htmlFor={id} className="form-label">{t('dues.amount')}</label>
          <input id={id} className="form-control" inputMode="decimal" autoComplete="off" style={{ maxWidth: 140 }} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="pos-bill-choices" role="group" aria-label={t('bill.method')}>
          {METHODS.map((m) => (
            <button key={m} type="button" className="pos-chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{t(`bill.method.${m}`)}</button>
          ))}
        </div>
        <button type="button" className="btn btn-success" disabled={busy} onClick={collect}>{t('dues.collect')}</button>
      </div>
      {error && <div className="text-danger" role="alert">{error}</div>}
    </li>
  );
}

export default function DuesPage() {
  const t = useT();
  const { showToast } = useToast();
  const [state, setState] = useState({ status: 'loading' });
  const [open, setOpen] = useState(null);

  const loadGuest = useCallback(async (customerId) => {
    const res = await fetch(`/api/dues/${customerId}`).catch(() => null);
    setOpen(res?.ok ? await res.json() : null);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/dues');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setState({ status: 'error', message: data.message });
        return;
      }
      setState({ status: 'ready', guests: await res.json() });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const collected = async (bill) => {
    showToast(t('dues.collected', { number: bill.invoiceNumber }));
    await load();
    if (open) await loadGuest(open.customerId);
  };

  const total = state.status === 'ready' ? state.guests.reduce((sum, g) => sum + Number(g.total), 0) : 0;

  return (
    <main className="container py-3 d-flex flex-column gap-3">
      <h1 className="h4 mb-0"><Icon name="book-open" className="me-2" />{t('dues.title')}</h1>
      {state.status === 'loading' && <StateMessage kind="loading" />}
      {state.status === 'error' && <div className="alert alert-danger" role="alert">{state.message || t('common.error')}</div>}
      {state.status === 'ready' && (
        <>
          <p className="mb-0" data-testid="dues-total">{t('dues.total', { amount: formatMoney(total) })}</p>
          {state.guests.length === 0 && <p className="text-body-secondary mb-0">{t('dues.none')}</p>}
          {state.guests.length > 0 && (
            <table className="table table-sm align-middle">
              <thead>
                <tr><th>{t('dues.guest')}</th><th>{t('dues.bills')}</th><th>{t('dues.owes')}</th><th>{t('dues.oldest')}</th><th /></tr>
              </thead>
              <tbody>
                {state.guests.map((g) => (
                  <tr key={g.customerId}>
                    <td>{g.name}<div className="small text-body-secondary">{g.phone}</div></td>
                    <td>{g.bills}</td>
                    <td>{formatMoney(g.total)}</td>
                    <td>{dateOf(g.oldestAt)}</td>
                    <td><button type="button" className="btn btn-outline-primary btn-sm" onClick={() => loadGuest(g.customerId)}>{t('dues.open')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {open && (
        <section aria-labelledby="dues-guest-title" className="d-flex flex-column gap-2">
          <h2 id="dues-guest-title" className="h5 mb-0">{t('dues.guestTitle', { name: open.name, amount: formatMoney(open.total) })}</h2>
          {open.bills.length === 0 && <p className="mb-0">{t('dues.guestClear')}</p>}
          <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
            {open.bills.map((b) => <CollectRow key={`${b.billId}-${b.version}`} bill={b} onCollected={collected} />)}
          </ul>
        </section>
      )}
    </main>
  );
}
