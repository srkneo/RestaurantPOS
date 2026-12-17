import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import StateMessage from '../ui/StateMessage';
import { Field, send } from '../ui/forms';
import { formatMoney } from '../ui/format';
import { dayKey, groupByDay, MAX_DAYS_AHEAD, useAdvanceOn } from './advanceOrders';

// ADV1b (Mahesh, 13 Dec 2026): Orders page, Orders or Advance orders. Shown only when advance orders are on.
export function OrdersViewSwitch({ view, onChange }) {
  const t = useT();
  const on = useAdvanceOn();
  if (!on) return null;
  return (
    <div className="pos-type" role="group" aria-label={t('advance.views')}>
      <button type="button" className="pos-chip" aria-pressed={view !== 'advance'} onClick={() => onChange('orders')}>{t('advance.viewOrders')}</button>
      <button type="button" className="pos-chip" aria-pressed={view === 'advance'} onClick={() => onChange('advance')}>{t('advance.viewAdvance')}</button>
    </div>
  );
}

const time = (value) => new Date(value).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// The Advance tab: today, tomorrow and later, soonest first.
export default function AdvanceOrdersTab({ onShowOrders }) {
  const t = useT();
  const { showToast } = useToast();
  const [list, setList] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [paying, setPaying] = useState(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [cancelling, setCancelling] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadState('loading');
    const from = new Date();
    from.setDate(from.getDate() - 1);
    const to = new Date();
    to.setDate(to.getDate() + MAX_DAYS_AHEAD);
    try {
      const res = await fetch(`/api/advance-orders?from=${dayKey(from)}&to=${dayKey(to)}`);
      if (!res.ok) throw new Error('load');
      setList(await res.json());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // One action on an order; the answer replaces it in the list.
  const act = async (url, body, done) => {
    setBusy(true);
    setError('');
    const res = await send(url, 'POST', body).catch(() => null);
    setBusy(false);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) {
      const message = data?.message || t('common.error');
      if (done) setError(message); else showToast(message, 'error');
      return false;
    }
    setList((prev) => prev.map((o) => (o.id === data.id ? data : o)));
    window.dispatchEvent(new Event('advance-orders-changed'));
    if (done) showToast(done);
    return true;
  };

  const sendNow = (order) => act(`/api/advance-orders/${order.id}/release`, { version: order.version })
    .then((ok) => ok && showToast(t('advance.sent', { name: order.customerName })));

  const pay = async () => {
    const value = Number(amount);
    if (!(value > 0)) { setError(t('advance.amountBad')); return; }
    if (await act(`/api/advance-orders/${paying.id}/payments`, { method, amount: value, reference: null, version: paying.version }, t('advance.paid'))) setPaying(null);
  };

  const cancel = async () => {
    const text = reason.trim();
    if (text.length < 3) { setError(t('advance.reasonNeeded')); return; }
    if (await act(`/api/advance-orders/${cancelling.id}/cancel`, { reason: text, version: cancelling.version }, t('advance.cancelled'))) setCancelling(null);
  };

  const groups = groupByDay(list);
  const section = (key, orders) => (
    <section key={key} className="pos-card p-3 mb-3" aria-label={t(`advance.group.${key}`)} data-testid={`advance-group-${key}`}>
      <h2 className="h5">{t(`advance.group.${key}`)} ({orders.length})</h2>
      {orders.length === 0 ? <p className="pos-hint mb-0">{t('advance.none')}</p> : (
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('advance.when')}</th>
                <th>{t('advance.customer')}</th>
                <th>{t('advance.items')}</th>
                <th className="text-end">{t('advance.value')}</th>
                <th className="text-end">{t('advance.paidCol')}</th>
                <th>{t('advance.statusCol')}</th>
                <th aria-label={t('advance.actions')} />
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} data-advance-id={o.id}>
                  <td>{time(o.scheduledFor)}</td>
                  <td>
                    <div>{o.customerName} · {o.customerPhone}</div>
                    <div className="pos-hint">{t(o.orderType === 'Delivery' ? 'pos.delivery' : 'pos.takeaway')}{o.deliveryAddress ? ` · ${o.deliveryAddress}` : ''}</div>
                  </td>
                  <td>
                    <div>{o.itemsText}</div>
                    {o.note && <div className="pos-hint">{o.note}</div>}
                  </td>
                  <td className="text-end">{formatMoney(o.orderValue)}</td>
                  <td className="text-end">{formatMoney(o.advancePaid)}</td>
                  <td>
                    <div>{o.status === 'Released' && o.tokenNumber ? t('advance.inKitchen', { token: o.tokenNumber }) : t(`advance.status.${o.status}`)}</div>
                    {o.status === 'Booked' && o.releaseProblem && <div className="text-danger small" role="alert">{t('advance.problem', { reason: o.releaseProblem })}</div>}
                    {Number(o.toReturn) > 0 && <div className="text-warning-emphasis small" data-testid="advance-to-return">{t('advance.toReturn', { amount: formatMoney(o.toReturn) })}</div>}
                    {o.cancelReason && <div className="pos-hint">{o.cancelReason}</div>}
                  </td>
                  <td className="text-end">
                    {o.status === 'Booked' && (
                      <div className="d-flex flex-wrap gap-1 justify-content-end">
                        <button type="button" className="btn btn-outline-primary btn-sm" disabled={busy || Number(o.advancePaid) >= Number(o.orderValue)}
                          onClick={() => { setPaying(o); setAmount(''); setMethod('Cash'); setError(''); }}>{t('advance.takeMore')}</button>
                        <button type="button" className="btn btn-outline-secondary btn-sm" disabled={busy} onClick={() => sendNow(o)}>{t('advance.sendNow')}</button>
                        <button type="button" className="btn btn-outline-danger btn-sm" disabled={busy}
                          onClick={() => { setCancelling(o); setReason(''); setError(''); }}>{t('advance.cancel')}</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('orders.title')}</h1>
        <div className="d-flex flex-wrap align-items-end gap-2">
          <OrdersViewSwitch view="advance" onChange={(v) => v !== 'advance' && onShowOrders?.()} />
          <button type="button" className="btn btn-outline-secondary px-3" onClick={load}>{t('orders.refresh')}</button>
        </div>
      </div>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && ['today', 'tomorrow', 'later'].map((key) => section(key, groups[key]))}

      <FormDialog open={!!paying} title={t('advance.takeMoreTitle', { name: paying?.customerName ?? '' })} submitLabel={t('advance.save')}
        busy={busy} error={error} onCancel={() => setPaying(null)} onSubmit={pay}>
        <p className="pos-hint">{t('advance.paidSoFar', { paid: formatMoney(paying?.advancePaid ?? 0), value: formatMoney(paying?.orderValue ?? 0) })}</p>
        <Field id="advance-more" label={t('advance.amount')}>
          <input id="advance-more" className="form-control" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="pos-bill-choices my-2" role="group" aria-label={t('advance.method')}>
          {['Cash', 'Upi'].map((m) => (
            <button key={m} type="button" className="pos-chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{t(`bill.method.${m}`)}</button>
          ))}
        </div>
      </FormDialog>

      <FormDialog open={!!cancelling} title={t('advance.cancelTitle', { name: cancelling?.customerName ?? '' })} submitLabel={t('advance.cancel')}
        busy={busy} error={error} onCancel={() => setCancelling(null)} onSubmit={cancel}>
        {Number(cancelling?.advancePaid ?? 0) > 0 && <p className="pos-hint">{t('advance.returnHint', { amount: formatMoney(cancelling.advancePaid) })}</p>}
        <Field id="advance-reason" label={t('advance.reason')}>
          <input id="advance-reason" className="form-control" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </FormDialog>
    </main>
  );
}
