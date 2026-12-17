import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import Icon from '../ui/Icon';
import { Field, send } from '../ui/forms';
import { formatMoney } from '../ui/format';
import { deliveryAddressOk, deliveryMobile } from './deliveryRules';
import { checkAdvance, checkWhen, localInput, MIN_MINUTES_AHEAD, MAX_DAYS_AHEAD, useAdvanceOn } from './advanceOrders';

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

// ADV1b (Mahesh, 13 Dec 2026): on the POS, a takeaway or delivery cart can be booked for a later time (a cake for
// tomorrow) with an advance in Cash or UPI. It reaches the kitchen by itself shortly before the time.
export default function AdvanceOrderButton({ orderType, customerName, customerPhone, deliveryAddress, lines, orderValue, hasOpen, disabled, onBooked }) {
  const t = useT();
  const { showToast } = useToast();
  const on = useAdvanceOn();
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState('');
  const [advance, setAdvance] = useState('');
  const [method, setMethod] = useState('Cash');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [clientId, setClientId] = useState(newId);

  if (!on || (orderType !== 'Takeaway' && orderType !== 'Delivery')) return null;

  const start = () => {
    if (!String(customerName ?? '').trim()) { showToast(t('advance.nameNeeded'), 'error'); return; }
    if (!deliveryMobile(customerPhone)) { showToast(t('advance.phoneNeeded'), 'error'); return; }
    if (orderType === 'Delivery' && !deliveryAddressOk(deliveryAddress)) { showToast(t('pos.needDeliveryDetails'), 'error'); return; }
    if (hasOpen) { showToast(t('advance.noOpenItems'), 'error'); return; }
    const later = new Date(Date.now() + 24 * 3600000);
    later.setMinutes(0, 0, 0);
    setWhen(localInput(later));
    setAdvance('');
    setMethod('Cash');
    setNote('');
    setErrors({});
    setError('');
    setClientId(newId());
    setOpen(true);
  };

  const submit = async () => {
    const found = {};
    const whenProblem = checkWhen(when);
    if (whenProblem) found.when = t(whenProblem);
    const advanceProblem = checkAdvance(advance, orderValue);
    if (advanceProblem) found.advance = t(advanceProblem, { amount: formatMoney(orderValue ?? 0) });
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setError('');
    const res = await send('/api/advance-orders', 'POST', {
      orderType,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      deliveryAddress: orderType === 'Delivery' ? deliveryAddress.trim() : null,
      scheduledFor: new Date(when).toISOString(),
      items: lines(),
      note: note.trim() || null,
      advanceMethod: method,
      advanceAmount: Number(advance || 0),
      clientOrderId: clientId,
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const data = await res.json().catch(() => ({}));
      setOpen(false);
      showToast(t('advance.booked', { when: new Date(data.scheduledFor ?? when).toLocaleString() }));
      onBooked?.(data);
      window.dispatchEvent(new Event('advance-orders-changed'));
      return;
    }
    setError((await res?.json().catch(() => null))?.message || t(res ? 'common.error' : 'advance.needsConnection'));
  };

  const min = localInput(new Date(Date.now() + MIN_MINUTES_AHEAD * 60000));
  const max = localInput(new Date(Date.now() + MAX_DAYS_AHEAD * 86400000));

  return (
    <>
      <button type="button" className="btn btn-outline-secondary pos-advance" data-testid="pos-advance" onClick={start} disabled={disabled}>
        <Icon name="calendar-days" className="me-1" />{t('advance.button')}
      </button>
      <FormDialog open={open} title={t('advance.title')} submitLabel={t('advance.book')} busy={busy} error={error}
        onCancel={() => setOpen(false)} onSubmit={submit}>
        <p className="pos-hint">{t('advance.for', { name: customerName.trim(), value: formatMoney(orderValue ?? 0) })}</p>
        <Field id="advance-when" label={t('advance.when')} error={errors.when} hint={t('advance.whenHint')}>
          <input id="advance-when" type="datetime-local" className="form-control" min={min} max={max}
            value={when} onChange={(e) => setWhen(e.target.value)} />
        </Field>
        <Field id="advance-amount" label={t('advance.amount')} error={errors.advance} hint={t('advance.amountHint')}>
          <input id="advance-amount" className="form-control" inputMode="decimal" value={advance} onChange={(e) => setAdvance(e.target.value)} />
        </Field>
        <div className="pos-bill-choices my-2" role="group" aria-label={t('advance.method')}>
          {['Cash', 'Upi'].map((m) => (
            <button key={m} type="button" className="pos-chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{t(`bill.method.${m}`)}</button>
          ))}
        </div>
        <Field id="advance-note" label={t('advance.note')}>
          <input id="advance-note" className="form-control" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </FormDialog>
    </>
  );
}
