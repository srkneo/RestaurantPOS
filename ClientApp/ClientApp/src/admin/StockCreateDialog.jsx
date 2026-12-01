import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import { readErrors, send, Field } from '../ui/forms';

// FIX8: the small window behind 'Create stock item' in Sell from stock. Name and unit come from the menu item and are fixed;
// the owner enters how much is in stock now (required) and the warn level (optional). Create and link adds the stock item with
// POST /api/stock (the server writes the 'Opening stock' history line) and then links it with PUT /api/menu/{id}/stock-link.
// Cancel, the X and Esc create nothing.
const MAX = 1000000;
const qty = (n) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const parse = (v) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : Number(s);
};

export default function StockCreateDialog({ item, unit, onCancel, onLinked, onCreatedNotLinked }) {
  const t = useT();
  const { showToast } = useToast();
  const [form, setForm] = useState({ quantity: '', lowLevel: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = async () => {
    const quantity = parse(form.quantity);
    if (quantity === null || Number.isNaN(quantity)) { setErrors({ quantity: t('stock.badQty') }); return; }
    if (quantity < 0 || quantity > MAX) { setErrors({ quantity: t('stockCreate.badQuantity') }); return; }
    const lowLevel = parse(form.lowLevel) ?? 0;
    if (Number.isNaN(lowLevel) || lowLevel < 0 || lowLevel > MAX) { setErrors({ lowlevel: t('stockCreate.badLowLevel') }); return; }
    setBusy(true);
    setErrors({});
    try {
      const res = await send('/api/stock', 'POST', { name: item.name, unit, quantity, lowLevel });
      if (!res.ok) { setErrors(await readErrors(res)); return; }
      const created = await res.json();
      const linked = await send(`/api/menu/${item.id}/stock-link`, 'PUT', { stockItemId: created.id });
      if (!linked.ok) {
        const errs = await readErrors(linked);
        onCreatedNotLinked(created, errs.stockitemid || errs.general || '');
        return;
      }
      const link = await linked.json();
      showToast(t('stockCreate.done', { name: created.name, quantity: qty(created.quantity), unit: created.unit, item: item.name }));
      onLinked(link);
    } catch {
      setErrors({ general: t('pos.networkError') });
    } finally {
      setBusy(false);
    }
  };

  const formError = errors.name ?? errors.unit ?? errors.general;

  return (
    <FormDialog open title={t('stockCreate.title')} submitLabel={t('stockCreate.save')} busy={busy}
      error={formError === undefined ? undefined : (formError || t('common.error'))} onCancel={onCancel} onSubmit={save}>
      <Field id="stock-create-name" label={t('stock.name')}>
        <input id="stock-create-name" className="form-control" value={item.name} readOnly />
      </Field>
      <Field id="stock-create-unit" label={t('stock.unit')}>
        <input id="stock-create-unit" className="form-control" value={unit} readOnly />
      </Field>
      <Field id="stock-create-quantity" label={t('stock.opening')} error={errors.quantity}>
        <input id="stock-create-quantity" className="form-control" inputMode="decimal" autoComplete="off" value={form.quantity} onChange={set('quantity')} />
      </Field>
      <Field id="stock-create-low" label={t('stock.lowLevel')} error={errors.lowlevel}>
        <input id="stock-create-low" className="form-control" inputMode="decimal" autoComplete="off" value={form.lowLevel} onChange={set('lowLevel')} />
      </Field>
    </FormDialog>
  );
}
