import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import FormDialog from '../ui/FormDialog';
import { Field, readErrors, send } from '../ui/forms';

// EXPFIX1 (owner, 24 Dec 2026): puts a wrong expense of today right. The old line stays in the list, with a line that takes it back.
export default function ExpenseCorrection({ expense, categories, onClose, onSaved }) {
  const t = useT();
  const [form, setForm] = useState({ remove: false, category: expense.category, amount: String(expense.amount), paidFrom: expense.paidFrom, note: expense.note ?? '', reason: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const save = async () => {
    const amount = Number(form.amount.replace(/,/g, ''));
    if (!form.remove && !(amount > 0)) return setError(t('expenses.badAmount'));
    if (!form.reason.trim()) return setError(t('expenses.fix.reasonNeeded'));
    setBusy(true);
    setError('');
    try {
      const right = form.remove ? null : { category: form.category, amount, paidFrom: form.paidFrom, note: form.note.trim() || null };
      const res = await send(`/api/expenses/${expense.id}/correct`, 'POST', { reason: form.reason.trim(), expense: right });
      if (!res.ok) return setError((await readErrors(res)).general || t('common.error'));
      return onSaved();
    } catch {
      return setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog open title={t('expenses.fix.title')} submitLabel={t('expenses.fix.save')} busy={busy} error={error || null} onCancel={onClose} onSubmit={save}>
      <div className="form-check mb-3">
        <input id="expense-fix-remove" type="checkbox" className="form-check-input" checked={form.remove} onChange={(e) => setForm((f) => ({ ...f, remove: e.target.checked }))} />
        <label htmlFor="expense-fix-remove" className="form-check-label">{t('expenses.fix.remove')}</label>
      </div>
      {!form.remove && (
        <>
          <Field id="expense-fix-category" label={t('expenses.category')}>
            <select id="expense-fix-category" className="form-select" value={form.category} onChange={set('category')}>
              {[...new Set([expense.category, ...categories])].map((c) => <option key={c} value={c}>{t(`expenses.cat.${c}`)}</option>)}
            </select>
          </Field>
          <Field id="expense-fix-amount" label={t('expenses.amount')}>
            <input id="expense-fix-amount" className="form-control" inputMode="decimal" autoComplete="off" value={form.amount} onChange={set('amount')} />
          </Field>
          <Field id="expense-fix-from" label={t('expenses.paidFrom')}>
            <select id="expense-fix-from" className="form-select" value={form.paidFrom} onChange={set('paidFrom')}>
              <option value="Till">{t('expenses.from.Till')}</option>
              <option value="Other">{t('expenses.from.Other')}</option>
            </select>
          </Field>
          <Field id="expense-fix-note" label={t('expenses.note')}>
            <input id="expense-fix-note" className="form-control" maxLength={100} autoComplete="off" value={form.note} onChange={set('note')} />
          </Field>
        </>
      )}
      <Field id="expense-fix-reason" label={t('expenses.fix.reason')} hint={t('expenses.fix.hint')}>
        <input id="expense-fix-reason" className="form-control" maxLength={60} autoComplete="off" value={form.reason} onChange={set('reason')} />
      </Field>
    </FormDialog>
  );
}
