import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import { Field, readErrors, send } from '../ui/forms';
import { formatMoney } from '../ui/format';

const blank = { kind: 'out', amount: '', reason: '' };

// GCASH1 (owner, 24 Dec 2026): cash put into the drawer or taken out of it during the shift, so the count at closing still matches.
export default function RetailCashMove({ onSaved }) {
  const t = useT();
  const { showToast } = useToast();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const save = async () => {
    const text = form.amount.replace(/,/g, '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0) return setError(t('retail.cash.badAmount'));
    if (!form.reason.trim()) return setError(t('retail.cash.reasonNeeded'));
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/retail/shifts/current/cash', 'POST', { kind: form.kind, amount: Number(text), reason: form.reason.trim() });
      if (!res.ok) return setError((await readErrors(res)).general || t('common.error'));
      onSaved(await res.json());
      showToast(t(form.kind === 'in' ? 'retail.cash.savedIn' : 'retail.cash.savedOut', { amount: formatMoney(Number(text)) }));
      return setForm(null);
    } catch {
      return setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn btn-outline-secondary px-3" onClick={() => { setForm(blank); setError(''); }}>{t('retail.cash.button')}</button>
      <FormDialog open={form !== null} title={t('retail.cash.button')} submitLabel={t('advance.save')} busy={busy} error={error || null}
        onCancel={() => setForm(null)} onSubmit={save}>
        <div className="btn-group w-100 mb-3" role="radiogroup" aria-label={t('retail.cash.button')}>
          {['out', 'in'].map((kind) => (
            <React.Fragment key={kind}>
              <input type="radio" className="btn-check" name="retail-cash-kind" id={`retail-cash-${kind}`} value={kind} checked={form?.kind === kind} onChange={set('kind')} />
              <label className="btn btn-outline-primary" htmlFor={`retail-cash-${kind}`}>{t(`retail.cash.${kind}`)}</label>
            </React.Fragment>
          ))}
        </div>
        <Field id="retail-cash-amount" label={t('expenses.amount')}>
          <input id="retail-cash-amount" className="form-control" inputMode="decimal" autoComplete="off" value={form?.amount ?? ''} onChange={set('amount')} />
        </Field>
        <Field id="retail-cash-reason" label={t('dayClose.reason')} hint={t('retail.cash.reasonHint')}>
          <input id="retail-cash-reason" className="form-control" maxLength={100} autoComplete="off" value={form?.reason ?? ''} onChange={set('reason')} />
        </Field>
      </FormDialog>
    </>
  );
}
