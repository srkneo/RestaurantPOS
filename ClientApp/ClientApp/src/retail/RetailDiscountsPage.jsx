import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import CardTable from '../ui/CardTable';

// RTL05a (Mahesh, 15 Dec 2026): the fixed list of discounts a grocery cashier may pick at the counter, like
// "Senior citizen 5%". Cashiers can never type their own discount; the owner or manager sets them here.
const BLANK = { name: '', percent: '', maxAmount: '', isActive: true };

// The body for POST/PUT, or { error } with the key of the message to show.
export function discountBody(form) {
  const percent = Number(String(form.percent ?? '').trim());
  const maxText = String(form.maxAmount ?? '').trim();
  const maxAmount = maxText === '' ? null : Number(maxText);
  if (String(form.percent ?? '').trim() === '' || !Number.isFinite(percent) || (maxAmount !== null && !Number.isFinite(maxAmount))) {
    return { error: 'retail.discounts.numbersOnly' };
  }
  if (percent <= 0 || percent > 90) return { error: 'retail.discounts.percentRange' };
  if (maxAmount !== null && maxAmount <= 0) return { error: 'retail.discounts.maxAbove0' };
  return { body: { name: form.name.trim(), percent, maxAmount, isActive: form.isActive } };
}

const formOf = (d) => ({ name: d.name, percent: String(d.percent), maxAmount: d.maxAmount == null ? '' : String(d.maxAmount), isActive: d.isActive });

export default function RetailDiscountsPage() {
  const t = useT();
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(BLANK);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/retail/discounts?all=true');
      if (res.status === 403) {
        const body = await res.json().catch(() => null);
        setBlocked((body && body.message) || '');
        setLoadState('blocked');
        return;
      }
      if (!res.ok) throw new Error('load');
      setRows(await res.json());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const open = (d) => {
    setError(null);
    setEditing(d ?? {});
    setForm(d ? formOf(d) : BLANK);
  };

  const submit = async () => {
    const result = discountBody(form);
    if (result.error) {
      setError(t(result.error));
      return;
    }
    setBusy(true);
    try {
      const res = await send(editing?.id ? `/api/retail/discounts/${editing.id}` : '/api/retail/discounts', editing?.id ? 'PUT' : 'POST', result.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const saved = await res.json();
      setEditing(null);
      showToast(t('retail.discounts.saved', { name: saved.name }));
      load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.discounts.title')}</h1>
        {loadState === 'ready' && <button type="button" className="btn btn-primary px-3" onClick={() => open(null)}>{t('retail.discounts.add')}</button>}
      </div>
      <p className="pos-hint">{t('retail.discounts.hint')}</p>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t('retail.discounts.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <CardTable>
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('retail.discounts.name')}</th>
                <th className="text-end">{t('retail.discounts.percent')}</th>
                <th className="text-end">{t('retail.discounts.max')}</th>
                <th>{t('retail.discounts.state')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} data-testid={`retail-discount-${d.id}`}>
                  <td>{d.name}</td>
                  <td className="text-end">{`${Number(d.percent)}%`}</td>
                  <td className="text-end">{d.maxAmount == null ? t('retail.discounts.noMax') : formatMoney(d.maxAmount)}</td>
                  <td>{d.isActive ? t('retail.discounts.on') : <span className="text-muted">{t('retail.discounts.off')}</span>}</td>
                  <td className="text-end">
                    <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.discounts.editOf', { name: d.name })} onClick={() => open(d)}>
                      {t('retail.discounts.edit')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardTable>
      )}

      <FormDialog
        open={editing !== null}
        title={editing?.id ? t('retail.discounts.editTitle') : t('retail.discounts.addTitle')}
        submitLabel={t('retail.discounts.save')}
        busy={busy}
        error={error}
        onCancel={() => setEditing(null)}
        onSubmit={submit}
      >
        <div className="row g-3">
          <div className="col-12">
            <Field id="retail-discount-name" label={t('retail.discounts.name')}>
              <input id="retail-discount-name" className="form-control" maxLength={60} value={form.name} onChange={setField('name')} />
            </Field>
          </div>
          <div className="col-6">
            <Field id="retail-discount-percent" label={t('retail.discounts.percentLabel')}>
              <input id="retail-discount-percent" className="form-control" inputMode="decimal" value={form.percent} onChange={setField('percent')} />
            </Field>
          </div>
          <div className="col-6">
            <Field id="retail-discount-max" label={t('retail.discounts.maxLabel')} hint={t('retail.discounts.maxHint')}>
              <input id="retail-discount-max" className="form-control" inputMode="decimal" value={form.maxAmount} onChange={setField('maxAmount')} />
            </Field>
          </div>
          <div className="col-12 form-check ms-2">
            <input id="retail-discount-on" type="checkbox" className="form-check-input" checked={form.isActive} onChange={setField('isActive')} />
            <label htmlFor="retail-discount-on" className="form-check-label">{t('retail.discounts.activeLabel')}</label>
          </div>
        </div>
      </FormDialog>
    </main>
  );
}
