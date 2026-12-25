import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import CardTable from '../ui/CardTable';
import RetailKhataRemind, { useReminders } from './RetailKhataRemind';
import RetailKhataTakeBack from './RetailKhataTakeBack';

// RTL08d (Mahesh, 15 Dec 2026): the grocery khata. Off by default: only customers the owner or manager adds here, each
// with a credit limit, can buy on khata. Cashiers see who owes what and take payments in cash or UPI.
export const MAX_LIMIT = 100000;
const KEEPERS = ['admin', 'manager'];

// A typed amount in rupees: { value } or { error } (more than 0, at most 2 decimals, up to max).
export function amountOf(text, max) {
  const s = String(text ?? '').trim();
  if (s === '') return { error: 'retail.khata.typeAmount' };
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: 'retail.khata.amountNumbers' };
  const value = Number(s);
  if (value <= 0) return { error: 'retail.khata.amountAbove0' };
  if (s.includes('.') && s.split('.')[1].replace(/0+$/, '').length > 2) return { error: 'retail.khata.amountDecimals' };
  if (max != null && value > max) return { error: 'retail.khata.amountMax' };
  return { value };
}

// A typed mobile number as 10 digits, null when empty, or undefined when it can't be one. A leading 91 is dropped.
export function phoneOf(text) {
  const digits = String(text ?? '').replace(/\D/g, '');
  if (digits === '') return null;
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return ten.length === 10 ? ten : undefined;
}

// The body for POST or PUT /api/retail/khata/customers, or { error }.
export function customerBody(form) {
  const name = String(form.name ?? '').trim();
  if (!name) return { error: 'retail.khata.nameNeeded' };
  if (name.length > 60) return { error: 'retail.khata.nameLong' };
  const phone = phoneOf(form.phone);
  if (phone === undefined) return { error: 'retail.khata.phoneBad' };
  const limit = amountOf(form.creditLimit, MAX_LIMIT);
  if (limit.error) return { error: limit.error === 'retail.khata.typeAmount' ? 'retail.khata.limitNeeded' : 'retail.khata.limitRange' };
  const note = String(form.note ?? '').trim();
  if (note.length > 100) return { error: 'retail.khata.noteLong' };
  return { body: { name, phone, creditLimit: limit.value, isActive: form.isActive !== false, note: note || null } };
}

// The body for POST /api/retail/khata/customers/{id}/payments, or { error, vars }.
export function paymentBody(customer, form) {
  if (customer.balance <= 0) return { error: 'retail.khata.nothingOwed', vars: { name: customer.name } };
  const amount = amountOf(form.amount, customer.balance);
  if (amount.error) return { error: amount.error, vars: { name: customer.name, owes: formatMoney(customer.balance) } };
  if (form.mode !== 'cash' && form.mode !== 'upi') return { error: 'retail.khata.pickMode' };
  const note = String(form.note ?? '').trim();
  if (note.length > 100) return { error: 'retail.khata.noteLong' };
  return { body: { amount: amount.value, mode: form.mode, note: note || null } };
}

const showDate = (value) => parseServerDate(value)?.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) ?? '';
const blankCustomer = () => ({ name: '', phone: '', creditLimit: '', note: '', isActive: true });

export default function RetailKhataPage() {
  const t = useT();
  const { showToast } = useToast();
  const auth = useAuth();
  const keeper = (auth?.user?.roles ?? []).some((r) => KEEPERS.includes(r));
  const [reminded, setReminded] = useReminders(keeper);
  const [rows, setRows] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blankCustomer);
  const [paying, setPaying] = useState(null);
  const [pay, setPay] = useState({ amount: '', mode: 'cash', note: '' });
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (all) params.set('all', 'true');
      const query = params.toString();
      const res = await fetch(`/api/retail/khata/customers${query ? `?${query}` : ''}`);
      if (!res.ok) throw new Error('load');
      setRows(await res.json());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, [q, all]);

  useEffect(() => {
    load();
  }, [load]);

  const openCustomer = (row) => {
    setForm(row
      ? { name: row.name, phone: row.phone ?? '', creditLimit: String(row.creditLimit), note: row.note ?? '', isActive: row.isActive }
      : blankCustomer());
    setError('');
    setEditing(row ?? 'new');
  };

  const saveCustomer = async () => {
    const built = customerBody(form);
    if (built.error) {
      setError(t(built.error));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const isNew = editing === 'new';
      const res = await send(isNew ? '/api/retail/khata/customers' : `/api/retail/khata/customers/${editing.id}`, isNew ? 'POST' : 'PUT', built.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('retail.khata.saveFailed'));
        return;
      }
      showToast(t(isNew ? 'retail.khata.added' : 'retail.khata.updated', { name: built.body.name }));
      setEditing(null);
      await load();
    } catch {
      setError(t('retail.khata.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const openPayment = (row) => {
    setPay({ amount: String(row.balance), mode: 'cash', note: '' });
    setError('');
    setPaying(row);
  };

  const savePayment = async () => {
    const built = paymentBody(paying, pay);
    if (built.error) {
      setError(t(built.error, built.vars));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await send(`/api/retail/khata/customers/${paying.id}/payments`, 'POST', built.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('retail.khata.saveFailed'));
        return;
      }
      const after = await res.json();
      showToast(t(`retail.khata.paid.${built.body.mode}`, { name: paying.name, amount: formatMoney(built.body.amount), owes: formatMoney(after.balance) }));
      setPaying(null);
      await load();
    } catch {
      setError(t('retail.khata.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (row) => {
    setDetail({ row, data: null, state: 'loading' });
    try {
      const res = await fetch(`/api/retail/khata/customers/${row.id}`);
      if (!res.ok) throw new Error('detail');
      setDetail({ row, data: await res.json(), state: 'ready' });
    } catch {
      setDetail({ row, data: null, state: 'error' });
    }
  };

  const entryText = (e) => {
    if (e.kind === 'bill') return t('retail.khata.entry.bill', { number: e.saleNumber ?? '' });
    if (e.correctsId) return t('retail.khata.back.entry');
    if (e.kind === 'return') return t('retail.khata.entry.return', { number: e.saleNumber ?? '' });
    return t(`retail.khata.entry.payment.${e.mode}`);
  };

  const owed = rows.reduce((sum, r) => sum + Math.max(0, r.balance), 0);

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.khata.title')}</h1>
        {keeper && loadState === 'ready' && <button type="button" className="btn btn-primary px-3" onClick={() => openCustomer(null)}>{t('retail.khata.add')}</button>}
      </div>
      <p className="pos-hint">{t('retail.khata.hint')}</p>
      <div className="d-flex flex-wrap align-items-center gap-3 mb-3">
        <form role="search" className="d-flex gap-2" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }}>
          <label htmlFor="retail-khata-search" className="visually-hidden">{t('retail.khata.search')}</label>
          <input id="retail-khata-search" className="form-control w-auto" placeholder={t('retail.khata.search')} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn btn-outline-secondary px-3">{t('retail.khata.searchButton')}</button>
        </form>
        {keeper && (
          <div className="form-check mb-0">
            <input id="retail-khata-all" className="form-check-input" type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            <label htmlFor="retail-khata-all" className="form-check-label">{t('retail.khata.showStopped')}</label>
          </div>
        )}
      </div>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t(q ? 'retail.khata.noMatch' : keeper ? 'retail.khata.emptyOwner' : 'retail.khata.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <>
          <p className="mb-2" data-testid="retail-khata-owed">{t('retail.khata.owedTotal', { amount: formatMoney(owed) })}</p>
          <CardTable>
            <table className="table align-middle mb-0">
              <thead>
                <tr>
                  <th>{t('retail.khata.customer')}</th>
                  <th className="text-end">{t('retail.khata.limit')}</th>
                  <th className="text-end">{t('retail.khata.owes')}</th>
                  <th className="text-end">{t('retail.khata.canTake')}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid={`retail-khata-${r.id}`}>
                    <td>
                      {r.name}
                      {!r.isActive && <span className="badge text-bg-secondary ms-2">{t('retail.khata.stopped')}</span>}
                      {r.phone && <div className="small text-muted">{r.phone}</div>}
                    </td>
                    <td className="text-end">{formatMoney(r.creditLimit)}</td>
                    <td className={`text-end${r.balance > 0 ? ' fw-semibold' : ''}`}>{formatMoney(r.balance)}</td>
                    <td className="text-end">{formatMoney(r.available)}</td>
                    <td className="text-end text-nowrap">
                      <button type="button" className="btn btn-outline-primary btn-sm px-3 me-2" disabled={r.balance <= 0} aria-label={t('retail.khata.payOf', { name: r.name })} onClick={() => openPayment(r)}>{t('retail.khata.pay')}</button>
                      {keeper && r.balance > 0 && <RetailKhataRemind row={r} at={reminded[r.id]} onReminded={setReminded} />}
                      {keeper && <button type="button" className="btn btn-outline-secondary btn-sm px-3 me-2" aria-label={t('retail.khata.openOf', { name: r.name })} onClick={() => openDetail(r)}>{t('retail.khata.open')}</button>}
                      {keeper && <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.khata.editOf', { name: r.name })} onClick={() => openCustomer(r)}>{t('retail.khata.edit')}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardTable>
        </>
      )}

      <FormDialog
        open={editing !== null}
        title={editing === 'new' ? t('retail.khata.addTitle') : editing ? t('retail.khata.editTitle', { name: editing.name }) : ''}
        submitLabel={t('retail.khata.save')}
        busy={busy}
        error={editing !== null ? error : ''}
        onCancel={() => setEditing(null)}
        onSubmit={saveCustomer}
      >
        <div className="row g-3">
          <div className="col-12">
            <Field id="retail-khata-name" label={t('retail.khata.name')}>
              <input id="retail-khata-name" className="form-control" maxLength={60} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </Field>
          </div>
          <div className="col-md-6">
            <Field id="retail-khata-phone" label={t('retail.khata.phone')}>
              <input id="retail-khata-phone" className="form-control" inputMode="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
            </Field>
          </div>
          <div className="col-md-6">
            <Field id="retail-khata-limit" label={t('retail.khata.limit')} hint={t('retail.khata.limitHint')}>
              <input id="retail-khata-limit" className="form-control" inputMode="decimal" value={form.creditLimit} onChange={(e) => setForm((f) => ({ ...f, creditLimit: e.target.value }))} />
            </Field>
          </div>
          <div className="col-12">
            <Field id="retail-khata-note" label={t('retail.khata.note')}>
              <input id="retail-khata-note" className="form-control" maxLength={100} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
            </Field>
          </div>
          {editing !== 'new' && (
            <div className="col-12 form-check ms-2">
              <input id="retail-khata-active" className="form-check-input" type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />
              <label htmlFor="retail-khata-active" className="form-check-label">{t('retail.khata.active')}</label>
            </div>
          )}
        </div>
      </FormDialog>

      <FormDialog
        open={paying !== null}
        title={paying ? t('retail.khata.payTitle', { name: paying.name, owes: formatMoney(paying.balance) }) : ''}
        submitLabel={t('retail.khata.savePayment')}
        busy={busy}
        error={paying !== null ? error : ''}
        onCancel={() => setPaying(null)}
        onSubmit={savePayment}
      >
        <div className="row g-3">
          <div className="col-md-6">
            <Field id="retail-khata-amount" label={t('retail.khata.amount')}>
              <input id="retail-khata-amount" className="form-control" inputMode="decimal" value={pay.amount} onChange={(e) => setPay((p) => ({ ...p, amount: e.target.value }))} />
            </Field>
          </div>
          <fieldset className="col-md-6">
            <legend className="form-label fs-6">{t('retail.khata.paidBy')}</legend>
            {['cash', 'upi'].map((m) => (
              <div key={m} className="form-check form-check-inline">
                <input id={`retail-khata-mode-${m}`} className="form-check-input" type="radio" name="retail-khata-mode" checked={pay.mode === m} onChange={() => setPay((p) => ({ ...p, mode: m }))} />
                <label htmlFor={`retail-khata-mode-${m}`} className="form-check-label">{t(`retail.khata.mode.${m}`)}</label>
              </div>
            ))}
          </fieldset>
          <div className="col-12">
            <Field id="retail-khata-pay-note" label={t('retail.khata.note')}>
              <input id="retail-khata-pay-note" className="form-control" maxLength={100} value={pay.note} onChange={(e) => setPay((p) => ({ ...p, note: e.target.value }))} />
            </Field>
          </div>
        </div>
      </FormDialog>

      <FormDialog
        open={detail !== null}
        size="wide"
        hideCancel
        title={detail ? t('retail.khata.detailTitle', { name: detail.row.name }) : ''}
        submitLabel={t('retail.khata.done')}
        onCancel={() => setDetail(null)}
        onSubmit={() => setDetail(null)}
      >
        {detail?.state === 'loading' && <StateMessage kind="loading" />}
        {detail?.state === 'error' && <StateMessage kind="error" />}
        {detail?.state === 'ready' && (
          <div>
            <p className="mb-2">{t('retail.khata.detailLine', { owes: formatMoney(detail.data.customer.balance), limit: formatMoney(detail.data.customer.creditLimit) })}</p>
            {detail.data.entries.length === 0
              ? <p className="text-muted mb-0">{t('retail.khata.noEntries')}</p>
              : (
                <div className="table-responsive">
                  <table className="table table-sm align-middle mb-0">
                    <tbody>
                      {detail.data.entries.map((e) => (
                        <tr key={e.id} data-testid={`retail-khata-entry-${e.id}`}>
                          <td className="text-nowrap">{showDate(e.createdAt)}</td>
                          <td>{entryText(e)}{e.note && e.kind !== 'return' ? <div className="small text-muted">{e.note}</div> : null}</td>
                          <td className={`text-end${e.corrected ? ' text-decoration-line-through' : ''}`}>{e.kind === 'bill' || e.amount < 0 ? '+' : '-'}{formatMoney(Math.abs(e.amount))}</td>
                          <td className="text-end">{keeper && e.kind === 'payment' && !e.corrected && !e.correctsId && <RetailKhataTakeBack entry={e} onDone={() => { openDetail(detail.row); load(); }} />}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </div>
        )}
      </FormDialog>
    </main>
  );
}
