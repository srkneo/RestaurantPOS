import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import CardTable from '../ui/CardTable';
import RetailBillPhoto from './RetailBillPhoto';
import { joinLine, photoHead, photoLine } from './billPhoto';
import { formatQty, quantityOf } from './RetailStockPage';
import { withBatches } from './retailBatches';
import RetailPurchaseFix, { formOf, lineOf } from './RetailPurchaseFix';

// RTL07d (Mahesh, 15 Dec 2026): the owner or manager types each supplier bill. Saving it brings the stock in and
// updates each product's cost price and MRP. The same supplier bill can't be entered twice.
const MAX_PRICE = 1000000;
const MAX_LINES = 200;

// Today in the shop's own time, as the yyyy-mm-dd a date box uses.
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// A typed price: { value }, { value: null } when empty and not required, or { error }.
export function priceOf(text, required) {
  const s = String(text ?? '').trim();
  if (s === '') return required ? { error: 'retail.purchases.costNeeded' } : { value: null };
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: 'retail.purchases.priceNumbers' };
  const value = Number(s);
  if (value <= 0 || value > MAX_PRICE) return { error: 'retail.purchases.priceRange' };
  if (s.includes('.') && s.split('.')[1].replace(/0+$/, '').length > 2) return { error: 'retail.purchases.priceDecimals' };
  return { value };
}

export const lineAmount = (quantity, cost) => Math.round(Number(quantity) * Number(cost) * 100) / 100;

// A new bill line from a product found by scan or search; the last cost price and the MRP are filled in.
export function lineFor(product) {
  return {
    productId: product.id,
    name: product.name,
    unit: product.unit,
    quantity: '1',
    costPrice: product.costPrice == null ? '' : String(product.costPrice),
    mrp: product.mrp == null ? '' : String(product.mrp),
  };
}

// The body for POST /api/retail/purchases, or { error, vars } with the key of the first problem.
export function purchaseBody(form, lines, now = new Date()) {
  const supplier = String(form.supplier ?? '').trim();
  const billNo = String(form.billNo ?? '').trim();
  const note = String(form.note ?? '').trim();
  if (!supplier) return { error: 'retail.purchases.supplierNeeded' };
  if (supplier.length > 100) return { error: 'retail.purchases.supplierLong' };
  if (!billNo) return { error: 'retail.purchases.billNoNeeded' };
  if (billNo.length > 40) return { error: 'retail.purchases.billNoLong' };
  if (form.billDate && form.billDate > today(now)) return { error: 'retail.purchases.future' };
  if (note.length > 200) return { error: 'retail.purchases.noteLong' };
  if (lines.length === 0) return { error: 'retail.purchases.noLines' };
  if (lines.length > MAX_LINES) return { error: 'retail.purchases.tooMany' };
  const body = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const vars = { line: i + 1 };
    const qty = quantityOf(l.quantity, l.unit);
    if (qty.error) return { error: qty.error, vars };
    const cost = priceOf(l.costPrice, true);
    if (cost.error) return { error: cost.error, vars };
    const mrp = priceOf(l.mrp, false);
    if (mrp.error) return { error: mrp.error, vars };
    if (mrp.value != null && cost.value > mrp.value) return { error: 'retail.purchases.costAboveMrp', vars };
    body.push({ productId: l.productId, quantity: qty.value, costPrice: cost.value, mrp: mrp.value });
  }
  return { body: { supplier, billNo, billDate: form.billDate || today(now), note: note || null, lines: body } };
}

const blankForm = () => ({ supplier: '', billNo: '', billDate: today(), note: '' });
const showDay = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' });
const showDate = (value) => parseServerDate(value)?.toLocaleDateString('en-IN', { dateStyle: 'medium' }) ?? '';

export default function RetailPurchasesPage() {
  const t = useT();
  const { showToast } = useToast();
  const scanRef = useRef(null);
  const [rows, setRows] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [entering, setEntering] = useState(false);
  const [form, setForm] = useState(blankForm);
  const [lines, setLines] = useState([]);
  const [scan, setScan] = useState('');
  const [choices, setChoices] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/retail/purchases${q ? `?q=${encodeURIComponent(q)}` : ''}`);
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
  }, [q]);

  useEffect(() => {
    load();
  }, [load]);

  const start = () => {
    setForm(blankForm());
    setLines([]);
    setScan('');
    setChoices(null);
    setMessage('');
    setError('');
    setEntering(true);
  };

  // SUPFIX1: the wrong bill is cancelled; the same bill opens again, filled in, to be typed right.
  const again = (bill) => {
    setDetail(null);
    load();
    start();
    setForm(formOf(bill));
    setLines(bill.lines.map(lineOf));
  };

  const addProduct = (product) => {
    setChoices(null);
    setScan('');
    if (lines.some((l) => l.productId === product.id)) {
      setMessage(t('retail.purchases.already', { name: product.name }));
    } else {
      setMessage('');
      setLines((current) => [...current, lineFor(product)]);
    }
    scanRef.current?.focus();
  };

  const onScan = async (e) => {
    e.preventDefault();
    const code = scan.trim();
    if (!code) return;
    setMessage('');
    setChoices(null);
    try {
      const res = await fetch(`/api/retail/products/code/${encodeURIComponent(code)}`);
      if (res.ok) {
        addProduct(await res.json());
        return;
      }
      if (res.status !== 404) throw new Error('scan');
      const found = await fetch(`/api/retail/products?q=${encodeURIComponent(code)}`);
      const list = found.ok ? await found.json() : [];
      if (list.length === 1) addProduct(list[0]);
      else if (list.length > 1) setChoices(list);
      else setMessage(t('retail.purchases.notFound', { code }));
    } catch {
      setMessage(t('pos.networkError'));
    }
  };

  const change = (productId, field, value) =>
    setLines((current) => current.map((l) => (l.productId === productId ? { ...l, [field]: value } : l)));

  const save = async (e) => {
    e.preventDefault();
    // P7-04b: each line can carry its batch number and expiry date from the pack.
    const result = withBatches(purchaseBody(form, lines), lines);
    if (result.error) {
      const problem = t(result.error);
      setError(result.vars ? t('retail.purchases.line', { line: result.vars.line, problem }) : problem);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await send('/api/retail/purchases', 'POST', result.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const saved = await res.json();
      showToast(t('retail.purchases.saved', { billNo: saved.billNo, supplier: saved.supplier, amount: formatMoney(saved.total) }));
      setEntering(false);
      load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (row) => {
    setDetail({ row, bill: null, state: 'loading' });
    try {
      const res = await fetch(`/api/retail/purchases/${row.id}`);
      if (!res.ok) throw new Error('detail');
      setDetail({ row, bill: await res.json(), state: 'ready' });
    } catch {
      setDetail({ row, bill: null, state: 'error' });
    }
  };

  const total = lines.reduce((sum, l) => {
    const qty = quantityOf(l.quantity, l.unit);
    const cost = priceOf(l.costPrice, true);
    return qty.error || cost.error ? sum : sum + lineAmount(qty.value, cost.value);
  }, 0);

  if (entering) {
    return (
      <main className="pos-page">
        <div className="pos-page-head d-flex align-items-center gap-2">
          <h1 className="mb-0 me-auto">{t('retail.purchases.newTitle')}</h1>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={() => setEntering(false)}>{t('retail.purchases.back')}</button>
        </div>
        <div className="pos-card p-3 mb-3">
          <div className="row g-3">
            <div className="col-md-4">
              <Field id="retail-purchase-supplier" label={t('retail.purchases.supplier')}>
                <input id="retail-purchase-supplier" className="form-control" maxLength={100} value={form.supplier} onChange={(e) => setForm((f) => ({ ...f, supplier: e.target.value }))} />
              </Field>
            </div>
            <div className="col-md-3">
              <Field id="retail-purchase-billno" label={t('retail.purchases.billNo')}>
                <input id="retail-purchase-billno" className="form-control" maxLength={40} value={form.billNo} onChange={(e) => setForm((f) => ({ ...f, billNo: e.target.value }))} />
              </Field>
            </div>
            <div className="col-md-2">
              <Field id="retail-purchase-date" label={t('retail.purchases.date')}>
                <input id="retail-purchase-date" type="date" className="form-control" max={today()} value={form.billDate} onChange={(e) => setForm((f) => ({ ...f, billDate: e.target.value }))} />
              </Field>
            </div>
            <div className="col-md-3">
              <Field id="retail-purchase-note" label={t('retail.purchases.note')}>
                <input id="retail-purchase-note" className="form-control" maxLength={200} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
              </Field>
            </div>
          </div>
        </div>
        <RetailBillPhoto onBill={(bill) => setForm((f) => photoHead(f, bill))} onLine={(product, read) => setLines((all) => joinLine(all, photoLine(lineFor(product), read)))} />
        <form className="d-flex flex-wrap align-items-end gap-2 mb-2" onSubmit={onScan}>
          <div>
            <label htmlFor="retail-purchase-scan" className="form-label">{t('retail.purchases.scan')}</label>
            <input id="retail-purchase-scan" ref={scanRef} className="form-control" autoFocus value={scan} onChange={(e) => setScan(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-outline-primary px-3">{t('retail.purchases.addProduct')}</button>
        </form>
        <p className="pos-hint">{t('retail.purchases.scanHint')}</p>
        <p className="pos-hint">{t('retail.batch.billHint')}</p>
        {message && <p className="text-danger" role="status">{message}</p>}
        {choices && (
          <div className="d-flex flex-wrap gap-2 mb-3" aria-label={t('retail.purchases.pick')}>
            {choices.map((p) => (
              <button key={p.id} type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => addProduct(p)}>{p.name}</button>
            ))}
          </div>
        )}
        <form onSubmit={save}>
          {lines.length > 0 && (
            <CardTable className="mb-3">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>{t('retail.purchases.product')}</th>
                    <th>{t('retail.purchases.quantity')}</th>
                    <th>{t('retail.purchases.cost')}</th>
                    <th>{t('retail.purchases.mrp')}</th>
                    <th>{t('retail.batch.batchNo')}</th>
                    <th>{t('retail.batch.expiry')}</th>
                    <th className="text-end">{t('retail.purchases.amount')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const qty = quantityOf(l.quantity, l.unit);
                    const cost = priceOf(l.costPrice, true);
                    return (
                      <tr key={l.productId} data-testid={`retail-purchase-line-${l.productId}`}>
                        <td>{l.name}<div className="small text-muted">{t(`retail.unit.${l.unit}`)}</div></td>
                        <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.purchases.qtyOf', { name: l.name })} value={l.quantity} onChange={(e) => change(l.productId, 'quantity', e.target.value)} /></td>
                        <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.purchases.costOf', { name: l.name })} value={l.costPrice} onChange={(e) => change(l.productId, 'costPrice', e.target.value)} /></td>
                        <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.purchases.mrpOf', { name: l.name })} value={l.mrp} onChange={(e) => change(l.productId, 'mrp', e.target.value)} /></td>
                        <td><input className="form-control form-control-sm" maxLength={40} aria-label={t('retail.batch.batchOf', { name: l.name })} value={l.batchNo ?? ''} onChange={(e) => change(l.productId, 'batchNo', e.target.value)} /></td>
                        <td><input type="date" className="form-control form-control-sm" aria-label={t('retail.batch.expiryOf', { name: l.name })} value={l.expiryDate ?? ''} onChange={(e) => change(l.productId, 'expiryDate', e.target.value)} /></td>
                        <td className="text-end">{qty.error || cost.error ? '' : formatMoney(lineAmount(qty.value, cost.value))}</td>
                        <td className="text-end">
                          <button type="button" className="btn btn-outline-danger btn-sm px-3" aria-label={t('retail.purchases.removeOf', { name: l.name })} onClick={() => setLines((current) => current.filter((x) => x.productId !== l.productId))}>{t('retail.purchases.remove')}</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardTable>
          )}
          <div className="d-flex flex-wrap align-items-center gap-3">
            <strong className="me-auto" data-testid="retail-purchase-total">{t('retail.purchases.billTotal', { amount: formatMoney(total) })}</strong>
            <button type="submit" className="btn btn-primary px-4" disabled={busy}>{t('retail.purchases.save')}</button>
          </div>
          {error && <p className="text-danger mt-2 mb-0" role="alert">{error}</p>}
        </form>
      </main>
    );
  }

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.purchases.title')}</h1>
        {loadState === 'ready' && <button type="button" className="btn btn-primary px-3" onClick={start}>{t('retail.purchases.add')}</button>}
      </div>
      <p className="pos-hint">{t('retail.purchases.hint')}</p>
      <form role="search" className="d-flex gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }}>
        <label htmlFor="retail-purchase-search" className="visually-hidden">{t('retail.purchases.search')}</label>
        <input id="retail-purchase-search" className="form-control w-auto" placeholder={t('retail.purchases.search')} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn btn-outline-secondary px-3">{t('retail.purchases.searchButton')}</button>
      </form>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t(q ? 'retail.purchases.noMatch' : 'retail.purchases.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <CardTable>
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('retail.purchases.date')}</th>
                <th>{t('retail.purchases.supplier')}</th>
                <th>{t('retail.purchases.billNo')}</th>
                <th className="text-end">{t('retail.purchases.lines')}</th>
                <th className="text-end">{t('retail.purchases.total')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={`retail-purchase-${r.id}`}>
                  <td className="text-nowrap">{showDate(r.billDate)}</td>
                  <td>{r.supplier}</td>
                  <td className={r.cancelled ? 'text-decoration-line-through' : undefined}>{r.billNo}</td>
                  <td className="text-end">{r.lineCount}</td>
                  <td className="text-end">{r.cancelled ? <span className="badge text-bg-secondary">{t('retail.purchases.fix.cancelled')}</span> : formatMoney(r.total)}</td>
                  <td className="text-end">
                    <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.purchases.openOf', { billNo: r.billNo, supplier: r.supplier })} onClick={() => openDetail(r)}>{t('retail.purchases.open')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardTable>
      )}

      <FormDialog
        open={detail !== null}
        size="wide"
        hideCancel
        title={detail ? t('retail.purchases.detailTitle', { billNo: detail.row.billNo, supplier: detail.row.supplier }) : ''}
        submitLabel={t('retail.purchases.done')}
        onCancel={() => setDetail(null)}
        onSubmit={() => setDetail(null)}
      >
        {detail?.state === 'loading' && <StateMessage kind="loading" />}
        {detail?.state === 'error' && <StateMessage kind="error" />}
        {detail?.state === 'ready' && (
          <div>
            <p className="mb-2">{showDate(detail.bill.billDate)}{detail.bill.note ? ` · ${detail.bill.note}` : ''}</p>
            <div className="table-responsive">
              <table className="table table-sm align-middle mb-2">
                <thead>
                  <tr>
                    <th>{t('retail.purchases.product')}</th>
                    <th className="text-end">{t('retail.purchases.quantity')}</th>
                    <th className="text-end">{t('retail.purchases.cost')}</th>
                    <th className="text-end">{t('retail.purchases.mrp')}</th>
                    <th className="text-end">{t('retail.purchases.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.bill.lines.map((l) => (
                    <tr key={l.productId} data-testid={`retail-purchase-detail-${l.productId}`}>
                      <td>
                        {l.name}
                        {l.expiryDate && <div className="small text-muted">{t('retail.batch.onLine', { batch: l.batchNo || '-', expiry: showDay(l.expiryDate) })}</div>}
                      </td>
                      <td className="text-end">{`${formatQty(l.quantity, l.unit)} ${t(`retail.unit.${l.unit}`)}`}</td>
                      <td className="text-end">{formatMoney(l.costPrice)}</td>
                      <td className="text-end">{l.mrp == null ? '' : formatMoney(l.mrp)}</td>
                      <td className="text-end">{formatMoney(l.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <strong>{t('retail.purchases.billTotal', { amount: formatMoney(detail.bill.total) })}</strong>
            <RetailPurchaseFix bill={detail.bill} onCancelled={again} />
          </div>
        )}
      </FormDialog>
    </main>
  );
}
