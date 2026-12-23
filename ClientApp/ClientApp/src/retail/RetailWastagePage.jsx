import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import { formatQty, quantityOf } from './RetailStockPage';
import { quickRange, rangeProblem } from './retailReports';
import { WASTE_REASONS, guessReason, reasonKey, reasonShares, wastageCsvUrl, wastageUrl, writeOffBody } from './retailWastage';

// P7-03b (Mahesh, 15 Dec 2026): grocery wastage for the owner and manager. Pick the days and the kind of loss, then
// see what was written off, its value at cost by kind and by product, each entry, and a CSV for Excel. Goods are
// written off here by barcode or short code (the same damage as on the stock screen).

const EMPTY_FORM = { code: '', product: null, qty: '', note: '', reason: 'other', picked: false };

export default function RetailWastagePage() {
  const t = useT();
  const { showToast } = useToast();
  const [range, setRange] = useState(() => quickRange('today'));
  const [businessToday, setBusinessToday] = useState(null);
  const [reason, setReason] = useState('');
  const [state, setState] = useState({ status: 'loading' });
  const [dialog, setDialog] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // r = null asks the server for today's business day (the first load).
  const load = useCallback(async (r, kind) => {
    if (r) {
      const problem = rangeProblem(r);
      if (problem) {
        setState({ status: 'error', messageKey: problem });
        return;
      }
    }
    setState({ status: 'loading' });
    try {
      const res = await fetch(wastageUrl(r, kind));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: 'error', message: data.message });
        return;
      }
      if (!r && data.from && data.to) {
        setRange({ from: data.from, to: data.to });
        setBusinessToday(data.to);
      }
      setState({ status: 'ready', report: data });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load(null, '');
  }, [load]);

  const pick = (kind) => {
    const r = quickRange(kind, businessToday);
    setRange(r);
    load(r, reason);
  };

  const unitName = (unit) => t(`retail.unit.${unit}`);

  const openWriteOff = () => {
    setForm(EMPTY_FORM);
    setError(null);
    setDialog(true);
  };

  const find = async () => {
    const code = form.code.trim();
    if (!code) {
      setError(t('retail.waste.typeCode'));
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/retail/products/code/${encodeURIComponent(code)}`);
      if (!res.ok) {
        const errors = await readErrors(res);
        setForm((f) => ({ ...f, product: null }));
        setError(errors.general || t('common.error'));
        return;
      }
      const product = await res.json();
      setForm((f) => ({ ...f, product }));
    } catch {
      setError(t('pos.networkError'));
    }
  };

  const save = async () => {
    const product = form.product;
    if (!product) {
      setError(t('retail.waste.findFirst'));
      return;
    }
    const qty = quantityOf(form.qty, product.unit);
    if (qty.error) {
      setError(t(qty.error));
      return;
    }
    const writeOff = writeOffBody(qty.value, form.reason, form.note);
    if (writeOff.error) {
      setError(t(writeOff.error));
      return;
    }
    setBusy(true);
    try {
      const res = await send(`/api/retail/stock/${product.id}/damage`, 'POST', writeOff.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      setDialog(false);
      showToast(t('retail.waste.saved', { name: product.name, qty: `${formatQty(qty.value, product.unit)} ${unitName(product.unit)}`, kind: t(reasonKey(form.reason)) }));
      load(range, reason);
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const report = state.report;
  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.waste.title')}</h1>
        <button type="button" className="btn btn-danger px-3" onClick={openWriteOff}>{t('retail.waste.writeOff')}</button>
      </div>
      <p className="pos-hint">{t('retail.waste.hint')}</p>
      <form className="d-flex flex-wrap align-items-end gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); load(range, reason); }}>
        <div>
          <label htmlFor="retail-waste-from" className="form-label">{t('retail.reports.from')}</label>
          <input id="retail-waste-from" type="date" className="form-control" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        </div>
        <div>
          <label htmlFor="retail-waste-to" className="form-label">{t('retail.reports.to')}</label>
          <input id="retail-waste-to" type="date" className="form-control" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </div>
        <div>
          <label htmlFor="retail-waste-filter" className="form-label">{t('retail.waste.filter')}</label>
          <select id="retail-waste-filter" className="form-select" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">{t('retail.waste.allKinds')}</option>
            {WASTE_REASONS.map((r) => <option key={r} value={r}>{t(reasonKey(r))}</option>)}
          </select>
        </div>
        <button type="submit" className="btn btn-primary px-4">{t('retail.reports.show')}</button>
        <button type="button" className="btn btn-outline-secondary" onClick={() => pick('today')}>{t('retail.reports.today')}</button>
        <button type="button" className="btn btn-outline-secondary" onClick={() => pick('week')}>{t('retail.reports.week')}</button>
        <button type="button" className="btn btn-outline-secondary" onClick={() => pick('month')}>{t('retail.reports.month')}</button>
      </form>

      {state.status === 'loading' && <StateMessage kind="loading" />}
      {state.status === 'error' && <StateMessage kind="error" message={state.messageKey ? t(state.messageKey) : state.message} onRetry={() => load(range, reason)} />}
      {state.status === 'ready' && report && report.count === 0 && <StateMessage kind="empty" message={t('retail.waste.none')} />}
      {state.status === 'ready' && report && report.count > 0 && (
        <>
          <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
            <strong data-testid="retail-waste-total">{t('retail.waste.total', { amount: formatMoney(report.value), count: report.count })}</strong>
            <a className="btn btn-outline-primary btn-sm ms-auto" href={wastageCsvUrl({ from: report.from, to: report.to }, reason)} download>{t('retail.waste.csv')}</a>
          </div>

          <section className="mb-4" aria-labelledby="retail-waste-kinds">
            <h2 id="retail-waste-kinds" className="h5">{t('retail.waste.byKind')}</h2>
            <table className="table table-sm mb-0">
              <tbody>
                {reasonShares(report.byReason, report.value).map((r) => (
                  <tr key={r.reason} data-testid={`retail-waste-kind-${r.reason}`}>
                    <th scope="row" className="fw-normal">{t(reasonKey(r.reason))}</th>
                    <td className="text-end">{t('retail.waste.entries', { count: r.count })}</td>
                    <td className="text-end">{formatMoney(r.value)}</td>
                    <td className="text-end text-muted">{`${r.share}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="mb-4" aria-labelledby="retail-waste-top">
            <h2 id="retail-waste-top" className="h5">{t('retail.waste.top')}</h2>
            <table className="table table-sm">
              <thead><tr><th scope="col">{t('retail.reports.product')}</th><th scope="col" className="text-end">{t('retail.reports.quantity')}</th><th scope="col" className="text-end">{t('retail.waste.value')}</th></tr></thead>
              <tbody>
                {report.topProducts.map((p) => (
                  <tr key={p.productId} data-testid={`retail-waste-top-${p.productId}`}>
                    <td>{p.name}</td>
                    <td className="text-end">{`${formatQty(p.quantity, p.unit)} ${unitName(p.unit)}`}</td>
                    <td className="text-end">{formatMoney(p.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="mb-4" aria-labelledby="retail-waste-list">
            <h2 id="retail-waste-list" className="h5">{t('retail.waste.list')}</h2>
            <div className="table-responsive">
              <table className="table table-sm align-middle">
                <thead>
                  <tr>
                    <th scope="col">{t('retail.stock.when')}</th>
                    <th scope="col">{t('retail.reports.product')}</th>
                    <th scope="col" className="text-end">{t('retail.reports.quantity')}</th>
                    <th scope="col">{t('retail.waste.kind')}</th>
                    <th scope="col">{t('retail.stock.reason')}</th>
                    <th scope="col" className="text-end">{t('retail.waste.value')}</th>
                    <th scope="col">{t('retail.stock.by')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.id} data-testid={`retail-waste-row-${r.id}`}>
                      <td className="text-nowrap">{parseServerDate(r.createdAt)?.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</td>
                      <td>{r.name}</td>
                      <td className="text-end">{`${formatQty(r.quantity, r.unit)} ${unitName(r.unit)}`}</td>
                      <td>{t(reasonKey(r.reason))}</td>
                      <td>{r.note}</td>
                      <td className="text-end">{formatMoney(r.value)}</td>
                      <td>{r.by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pos-hint">{t('retail.waste.valueHint')}</p>
          </section>
        </>
      )}

      <FormDialog
        open={dialog}
        title={t('retail.waste.writeOff')}
        submitLabel={t('retail.stock.save')}
        busy={busy}
        error={error}
        onCancel={() => setDialog(false)}
        onSubmit={save}
      >
        <div className="row g-3">
          <div className="col-12">
            <Field id="retail-waste-code" label={t('retail.waste.code')}>
              <div className="d-flex gap-2">
                <input id="retail-waste-code" className="form-control" autoComplete="off" value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value, product: null }))}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
                <button type="button" className="btn btn-outline-primary px-3" onClick={find}>{t('retail.waste.find')}</button>
              </div>
            </Field>
            {form.product && (
              <p className="mt-2 mb-0" data-testid="retail-waste-product">
                <strong>{form.product.name}</strong>
                {form.product.localName && <span className="text-muted ms-2">{form.product.localName}</span>}
              </p>
            )}
          </div>
          {form.product && (
            <>
              <div className="col-12">
                <Field id="retail-waste-qty" label={t('retail.stock.damaged', { unit: unitName(form.product.unit) })}>
                  <input id="retail-waste-qty" className="form-control" inputMode="decimal" value={form.qty} onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))} />
                </Field>
              </div>
              <div className="col-12">
                <Field id="retail-waste-note" label={t('retail.stock.reason')} hint={t('retail.stock.reasonHint')}>
                  <input id="retail-waste-note" className="form-control" maxLength={80} value={form.note}
                    onChange={(e) => { const note = e.target.value; setForm((f) => ({ ...f, note, reason: f.picked ? f.reason : guessReason(note) })); }} />
                </Field>
              </div>
              <div className="col-12">
                <Field id="retail-waste-kind" label={t('retail.waste.kind')} hint={t('retail.waste.kindHint')}>
                  <select id="retail-waste-kind" className="form-select" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value, picked: true }))}>
                    {WASTE_REASONS.map((r) => <option key={r} value={r}>{t(reasonKey(r))}</option>)}
                  </select>
                </Field>
              </div>
            </>
          )}
        </div>
      </FormDialog>
    </main>
  );
}
