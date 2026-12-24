import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import ConfirmDialog from '../ui/ConfirmDialog';
import CardTable from '../ui/CardTable';
import { formatQty, quantityOf } from './RetailStockPage';
import { WASTE_REASONS, reasonKey, writeOffBody } from './retailWastage';
import { DAY_CHOICES, batchesUrl, daysText, newBatchBody, statusKey } from './retailBatches';

// P7-04b (Mahesh, 15 Dec 2026): grocery batches and expiry for the owner and manager. The list shows batches that are
// past their expiry or close to it, with what is left and its value at cost. A batch is written off as wastage here,
// and a batch can be typed for stock already on the shelf. Sales don't pick a batch: the shop sells the oldest expiry
// first, so what is left is worked out from the stock on hand.

const showDay = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' });
const EMPTY_ADD = { code: '', product: null, notInBatch: null, batchNo: '', expiryDate: '', qty: '' };

export default function RetailExpiryPage() {
  const t = useT();
  const { showToast } = useToast();
  const [days, setDays] = useState(30);
  const [all, setAll] = useState(false);
  const [text, setText] = useState('');
  const [query, setQuery] = useState({ days: 30, all: false, q: '' });
  const [state, setState] = useState({ status: 'loading' });
  const [writeOff, setWriteOff] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [adding, setAdding] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const res = await fetch(batchesUrl(query.days, query.all, query.q));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: 'error', message: data.message });
        return;
      }
      setState({ status: 'ready', list: data });
    } catch {
      setState({ status: 'error' });
    }
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  const unitName = (unit) => t(`retail.unit.${unit}`);
  const qtyText = (qty, unit) => `${formatQty(qty, unit)} ${unitName(unit)}`;

  const openWriteOff = (row) => {
    setError(null);
    setWriteOff({ row, qty: String(row.left), reason: row.status === 'expired' ? 'expired' : 'damaged', note: '' });
  };

  const saveWriteOff = async () => {
    const { row } = writeOff;
    const qty = quantityOf(writeOff.qty, row.unit);
    if (qty.error) {
      setError(t(qty.error));
      return;
    }
    if (qty.value > Number(row.left)) {
      setError(t('retail.batch.moreThanLeft', { left: qtyText(row.left, row.unit) }));
      return;
    }
    const body = writeOffBody(qty.value, writeOff.reason, writeOff.note);
    if (body.error) {
      setError(t(body.error));
      return;
    }
    setBusy(true);
    try {
      const res = await send(`/api/retail/batches/${row.id}/write-off`, 'POST', body.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      setWriteOff(null);
      showToast(t('retail.waste.saved', { name: row.name, qty: qtyText(qty.value, row.unit), kind: t(reasonKey(writeOff.reason)) }));
      load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const row = removing;
    setRemoving(null);
    try {
      const res = await send(`/api/retail/batches/${row.id}`, 'DELETE');
      if (!res.ok) {
        const errors = await readErrors(res);
        showToast(errors.general || t('common.error'), 'error');
        return;
      }
      showToast(t('retail.batch.removed', { name: row.name }));
      load();
    } catch {
      showToast(t('pos.networkError'), 'error');
    }
  };

  const openAdd = () => {
    setError(null);
    setAdding(EMPTY_ADD);
  };

  const find = async () => {
    const code = adding.code.trim();
    if (!code) {
      setError(t('retail.waste.typeCode'));
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/retail/products/code/${encodeURIComponent(code)}`);
      if (!res.ok) {
        const errors = await readErrors(res);
        setAdding((a) => ({ ...a, product: null, notInBatch: null }));
        setError(errors.general || t('common.error'));
        return;
      }
      const product = await res.json();
      const batches = await fetch(`/api/retail/batches/product/${product.id}`);
      const info = batches.ok ? await batches.json() : null;
      setAdding((a) => ({ ...a, product, notInBatch: info ? info.notInBatch : null, qty: info && Number(info.notInBatch) > 0 ? String(info.notInBatch) : '' }));
    } catch {
      setError(t('pos.networkError'));
    }
  };

  const saveAdd = async () => {
    const product = adding.product;
    if (!product) {
      setError(t('retail.waste.findFirst'));
      return;
    }
    const qty = quantityOf(adding.qty, product.unit);
    if (qty.error) {
      setError(t(qty.error));
      return;
    }
    const body = newBatchBody(product.id, adding.batchNo, adding.expiryDate, qty.value);
    if (body.error) {
      setError(t(body.error));
      return;
    }
    setBusy(true);
    try {
      const res = await send('/api/retail/batches', 'POST', body.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      setAdding(null);
      showToast(t('retail.batch.added', { name: product.name, expiry: showDay(body.body.expiryDate) }));
      load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const list = state.list;
  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.batch.title')}</h1>
        <button type="button" className="btn btn-outline-primary px-3" onClick={openAdd}>{t('retail.batch.add')}</button>
      </div>
      <p className="pos-hint">{t('retail.batch.hint')}</p>
      <form className="d-flex flex-wrap align-items-end gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); setQuery({ days, all, q: text.trim() }); }}>
        <div>
          <label htmlFor="retail-expiry-days" className="form-label">{t('retail.batch.within')}</label>
          <select id="retail-expiry-days" className="form-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAY_CHOICES.map((d) => <option key={d} value={d}>{t('retail.batch.days', { count: d })}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="retail-expiry-search" className="form-label">{t('retail.batch.search')}</label>
          <input id="retail-expiry-search" className="form-control" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="form-check mb-2">
          <input id="retail-expiry-all" type="checkbox" className="form-check-input" checked={all} onChange={(e) => setAll(e.target.checked)} />
          <label htmlFor="retail-expiry-all" className="form-check-label">{t('retail.batch.all')}</label>
        </div>
        <button type="submit" className="btn btn-primary px-4">{t('retail.reports.show')}</button>
      </form>

      {state.status === 'loading' && <StateMessage kind="loading" />}
      {state.status === 'error' && <StateMessage kind="error" message={state.message} onRetry={load} />}
      {state.status === 'ready' && list && (
        <p data-testid="retail-expiry-summary">
          <strong className="text-danger me-3">{t('retail.batch.expiredSum', { count: list.expired, amount: formatMoney(list.expiredValue) })}</strong>
          <strong>{t('retail.batch.soonSum', { count: list.soon, days: list.days, amount: formatMoney(list.soonValue) })}</strong>
        </p>
      )}
      {state.status === 'ready' && list && list.batches.length === 0 && <StateMessage kind="empty" message={t('retail.batch.none')} />}
      {state.status === 'ready' && list && list.batches.length > 0 && (
        <CardTable>
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th scope="col">{t('retail.reports.product')}</th>
                <th scope="col">{t('retail.batch.batchNo')}</th>
                <th scope="col">{t('retail.batch.expiry')}</th>
                <th scope="col" className="text-end">{t('retail.batch.leftCol')}</th>
                <th scope="col" className="text-end">{t('retail.waste.value')}</th>
                <th scope="col">{t('retail.batch.from')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.batches.map((r) => {
                const when = daysText(r.daysLeft);
                return (
                  <tr key={r.id} data-testid={`retail-expiry-row-${r.id}`}>
                    <td>{r.name}</td>
                    <td>{r.batchNo || '-'}</td>
                    <td>
                      {showDay(r.expiryDate)}
                      <div className={`small ${r.status === 'expired' ? 'text-danger' : 'text-muted'}`}>{`${t(statusKey(r.status))}, ${t(when.key, when.vars)}`}</div>
                    </td>
                    <td className="text-end">{qtyText(r.left, r.unit)}</td>
                    <td className="text-end">{formatMoney(r.value)}</td>
                    <td>{r.supplier || t('retail.batch.typed')}</td>
                    <td className="text-end text-nowrap">
                      {Number(r.left) > 0 && (
                        <button type="button" className="btn btn-outline-danger btn-sm px-3 me-2" aria-label={t('retail.batch.writeOffOf', { name: r.name })} onClick={() => openWriteOff(r)}>{t('retail.batch.writeOff')}</button>
                      )}
                      {!r.supplier && Number(r.writtenOff) === 0 && (
                        <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.batch.removeOf', { name: r.name })} onClick={() => setRemoving(r)}>{t('retail.batch.remove')}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardTable>
      )}

      <FormDialog
        open={writeOff !== null}
        title={writeOff ? t('retail.batch.writeOffTitle', { name: writeOff.row.name }) : ''}
        submitLabel={t('retail.batch.writeOff')}
        busy={busy}
        error={error}
        onCancel={() => setWriteOff(null)}
        onSubmit={saveWriteOff}
      >
        {writeOff && (
          <div className="row g-3">
            <p className="col-12 mb-0">{t('retail.batch.leftNow', { left: qtyText(writeOff.row.left, writeOff.row.unit), expiry: showDay(writeOff.row.expiryDate) })}</p>
            <div className="col-12">
              <Field id="retail-expiry-qty" label={t('retail.stock.damaged', { unit: unitName(writeOff.row.unit) })}>
                <input id="retail-expiry-qty" className="form-control" inputMode="decimal" value={writeOff.qty} onChange={(e) => setWriteOff((w) => ({ ...w, qty: e.target.value }))} />
              </Field>
            </div>
            <div className="col-12">
              <Field id="retail-expiry-kind" label={t('retail.waste.kind')}>
                <select id="retail-expiry-kind" className="form-select" value={writeOff.reason} onChange={(e) => setWriteOff((w) => ({ ...w, reason: e.target.value }))}>
                  {WASTE_REASONS.map((r) => <option key={r} value={r}>{t(reasonKey(r))}</option>)}
                </select>
              </Field>
            </div>
            <div className="col-12">
              <Field id="retail-expiry-note" label={t('retail.batch.note')} hint={t('retail.batch.noteHint')}>
                <input id="retail-expiry-note" className="form-control" maxLength={80} value={writeOff.note} onChange={(e) => setWriteOff((w) => ({ ...w, note: e.target.value }))} />
              </Field>
            </div>
          </div>
        )}
      </FormDialog>

      <FormDialog
        open={adding !== null}
        title={t('retail.batch.add')}
        submitLabel={t('retail.batch.addSave')}
        busy={busy}
        error={error}
        onCancel={() => setAdding(null)}
        onSubmit={saveAdd}
      >
        {adding && (
          <div className="row g-3">
            <div className="col-12">
              <Field id="retail-batch-code" label={t('retail.waste.code')}>
                <div className="d-flex gap-2">
                  <input id="retail-batch-code" className="form-control" autoComplete="off" value={adding.code}
                    onChange={(e) => setAdding((a) => ({ ...a, code: e.target.value, product: null, notInBatch: null }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
                  <button type="button" className="btn btn-outline-primary px-3" onClick={find}>{t('retail.waste.find')}</button>
                </div>
              </Field>
              {adding.product && (
                <p className="mt-2 mb-0" data-testid="retail-batch-product">
                  <strong>{adding.product.name}</strong>
                  {adding.notInBatch != null && <span className="text-muted ms-2">{t('retail.batch.notInBatch', { qty: qtyText(adding.notInBatch, adding.product.unit) })}</span>}
                </p>
              )}
            </div>
            {adding.product && (
              <>
                <div className="col-md-6">
                  <Field id="retail-batch-no" label={t('retail.batch.batchNo')} hint={t('retail.batch.batchHint')}>
                    <input id="retail-batch-no" className="form-control" maxLength={40} value={adding.batchNo} onChange={(e) => setAdding((a) => ({ ...a, batchNo: e.target.value }))} />
                  </Field>
                </div>
                <div className="col-md-6">
                  <Field id="retail-batch-expiry" label={t('retail.batch.expiry')}>
                    <input id="retail-batch-expiry" type="date" className="form-control" value={adding.expiryDate} onChange={(e) => setAdding((a) => ({ ...a, expiryDate: e.target.value }))} />
                  </Field>
                </div>
                <div className="col-12">
                  <Field id="retail-batch-qty" label={t('retail.batch.qty', { unit: unitName(adding.product.unit) })}>
                    <input id="retail-batch-qty" className="form-control" inputMode="decimal" value={adding.qty} onChange={(e) => setAdding((a) => ({ ...a, qty: e.target.value }))} />
                  </Field>
                </div>
              </>
            )}
          </div>
        )}
      </FormDialog>

      <ConfirmDialog
        open={removing !== null}
        title={t('retail.batch.removeTitle')}
        message={removing ? t('retail.batch.removeAsk', { name: removing.name, expiry: showDay(removing.expiryDate) }) : ''}
        confirmLabel={t('retail.batch.remove')}
        danger
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </main>
  );
}
