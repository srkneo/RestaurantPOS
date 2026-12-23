import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import { formatQty, quantityOf } from './RetailStockPage';
import { today, lineAmount, priceOf } from './RetailPurchasesPage';
import { withBatches } from './retailBatches';
import {
  ORDER_STATUSES, isOpen, orderLineFor, withSuggestions, orderBody, receiveLinesFor, receiveBody, whatsappLink, smsLink,
} from './retailPurchaseOrders';

// P7-01b (Mahesh, 15 Dec 2026): purchase orders for the grocery shop. The owner or manager makes an order (by scan,
// search or from the low-stock list), shares it with the supplier on WhatsApp or SMS from this phone or computer, and
// receives the goods against it when they come. Each delivery is saved as a supplier bill.
const blankForm = () => ({ supplier: '', supplierPhone: '', expectedOn: '', note: '' });
const blankReceive = () => ({ billNo: '', billDate: today(), note: '' });
const showDate = (value) => parseServerDate(value)?.toLocaleDateString('en-IN', { dateStyle: 'medium' }) ?? '';
const showDay = (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '');

export default function RetailPurchaseOrdersPage() {
  const t = useT();
  const { showToast } = useToast();
  const scanRef = useRef(null);
  const [view, setView] = useState('list');
  const [status, setStatus] = useState('open');
  const [rows, setRows] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(blankForm);
  const [lines, setLines] = useState([]);
  const [scan, setScan] = useState('');
  const [choices, setChoices] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState(null);
  const [receive, setReceive] = useState(null);
  const [closing, setClosing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/retail/purchase-orders?status=${status}`);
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
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  const startNew = () => {
    setEditingId(null);
    setForm(blankForm());
    setLines([]);
    setScan('');
    setChoices(null);
    setMessage('');
    setError('');
    setView('edit');
  };

  const startEdit = (o) => {
    setEditingId(o.id);
    setForm({ supplier: o.supplier, supplierPhone: o.supplierPhone ?? '', expectedOn: o.expectedOn ?? '', note: o.note ?? '' });
    setLines(o.lines.map((l) => ({ productId: l.productId, name: l.name, unit: l.unit, quantity: String(l.quantity), costPrice: l.costPrice == null ? '' : String(l.costPrice) })));
    setMessage('');
    setError('');
    setView('edit');
  };

  const openOrder = async (id) => {
    setError('');
    try {
      const res = await fetch(`/api/retail/purchase-orders/${id}`);
      if (!res.ok) throw new Error('detail');
      setOrder(await res.json());
      setView('detail');
    } catch {
      showToast(t('pos.networkError'));
    }
  };

  const backToList = () => {
    setView('list');
    setOrder(null);
    load();
  };

  const addProduct = (product) => {
    setChoices(null);
    setScan('');
    if (lines.some((l) => l.productId === product.id)) {
      setMessage(t('retail.orders.already', { name: product.name }));
    } else {
      setMessage('');
      setLines((current) => [...current, orderLineFor(product)]);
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

  const fillLow = async () => {
    setMessage('');
    try {
      const supplier = form.supplier.trim();
      const res = await fetch(`/api/retail/purchase-orders/suggest${supplier ? `?supplier=${encodeURIComponent(supplier)}` : ''}`);
      if (!res.ok) throw new Error('suggest');
      const result = withSuggestions(lines, await res.json());
      setLines(result.lines);
      setMessage(result.added === 0 ? t('retail.orders.noneLow') : t('retail.orders.lowAdded', { count: result.added }));
    } catch {
      setMessage(t('pos.networkError'));
    }
  };

  const change = (productId, field, value) =>
    setLines((current) => current.map((l) => (l.productId === productId ? { ...l, [field]: value } : l)));

  const save = async (e) => {
    e.preventDefault();
    const result = orderBody(form, lines);
    if (result.error) {
      const problem = t(result.error);
      setError(result.vars ? t('retail.purchases.line', { line: result.vars.line, problem }) : problem);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await send(editingId ? `/api/retail/purchase-orders/${editingId}` : '/api/retail/purchase-orders', editingId ? 'PUT' : 'POST', result.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const saved = await res.json();
      showToast(t('retail.orders.saved', { number: saved.number, supplier: saved.supplier }));
      setOrder(saved);
      setView('detail');
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  // Marks the order sent (a sent order stays sent) and shows its text with the WhatsApp and SMS links.
  const sendOrder = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await send(`/api/retail/purchase-orders/${order.id}/send`, 'POST');
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      setOrder({ ...(await res.json()), sharing: true });
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(order.text);
      showToast(t('retail.orders.copied'));
    } catch {
      showToast(t('retail.orders.copyFailed'));
    }
  };

  const closeOrder = async () => {
    setClosing(false);
    setError('');
    try {
      const res = await send(`/api/retail/purchase-orders/${order.id}/close`, 'POST');
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const closed = await res.json();
      showToast(t(closed.status === 'cancelled' ? 'retail.orders.cancelledToast' : 'retail.orders.closedToast', { number: closed.number }));
      setOrder(closed);
    } catch {
      setError(t('pos.networkError'));
    }
  };

  const startReceive = () => setReceive({ form: blankReceive(), lines: receiveLinesFor(order), error: '' });

  const changeReceive = (productId, field, value) =>
    setReceive((r) => ({ ...r, lines: r.lines.map((l) => (l.productId === productId ? { ...l, [field]: value } : l)) }));

  const saveReceive = async () => {
    // P7-04b: each line that came can carry its batch number and expiry date from the pack.
    const result = withBatches(receiveBody(receive.form, receive.lines), receive.lines);
    if (result.error) {
      const problem = t(result.error);
      setReceive((r) => ({ ...r, error: result.vars ? t('retail.purchases.line', { line: result.vars.line, problem }) : problem }));
      return;
    }
    setBusy(true);
    try {
      const res = await send(`/api/retail/purchase-orders/${order.id}/receive`, 'POST', result.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setReceive((r) => ({ ...r, error: errors.general || t('common.error') }));
        return;
      }
      const bill = await res.json();
      showToast(t('retail.purchases.saved', { billNo: bill.billNo, supplier: bill.supplier, amount: formatMoney(bill.total) }));
      setReceive(null);
      await openOrder(order.id);
    } catch {
      setReceive((r) => ({ ...r, error: t('pos.networkError') }));
    } finally {
      setBusy(false);
    }
  };

  const estimate = lines.reduce((sum, l) => {
    const qty = quantityOf(l.quantity, l.unit);
    const cost = priceOf(l.costPrice, false);
    return qty.error || cost.error || cost.value == null ? sum : sum + lineAmount(qty.value, cost.value);
  }, 0);

  if (view === 'edit') {
    return (
      <main className="pos-page">
        <div className="pos-page-head d-flex align-items-center gap-2">
          <h1 className="mb-0 me-auto">{t(editingId ? 'retail.orders.editTitle' : 'retail.orders.newTitle')}</h1>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={() => (editingId && order ? setView('detail') : backToList())}>{t('retail.purchases.back')}</button>
        </div>
        <form onSubmit={save}>
          <div className="pos-card p-3 mb-3">
            <div className="row g-3">
              <div className="col-md-4">
                <Field id="retail-order-supplier" label={t('retail.purchases.supplier')}>
                  <input id="retail-order-supplier" className="form-control" maxLength={100} value={form.supplier} onChange={(e) => setForm((f) => ({ ...f, supplier: e.target.value }))} />
                </Field>
              </div>
              <div className="col-md-3">
                <Field id="retail-order-phone" label={t('retail.orders.phone')}>
                  <input id="retail-order-phone" className="form-control" inputMode="tel" maxLength={16} value={form.supplierPhone} onChange={(e) => setForm((f) => ({ ...f, supplierPhone: e.target.value }))} />
                </Field>
              </div>
              <div className="col-md-2">
                <Field id="retail-order-date" label={t('retail.orders.expectedOn')}>
                  <input id="retail-order-date" type="date" className="form-control" min={today()} value={form.expectedOn} onChange={(e) => setForm((f) => ({ ...f, expectedOn: e.target.value }))} />
                </Field>
              </div>
              <div className="col-md-3">
                <Field id="retail-order-note" label={t('retail.purchases.note')}>
                  <input id="retail-order-note" className="form-control" maxLength={200} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
                </Field>
              </div>
            </div>
          </div>
        </form>
        <form className="d-flex flex-wrap align-items-end gap-2 mb-2" onSubmit={onScan}>
          <div>
            <label htmlFor="retail-order-scan" className="form-label">{t('retail.purchases.scan')}</label>
            <input id="retail-order-scan" ref={scanRef} className="form-control" autoFocus value={scan} onChange={(e) => setScan(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-outline-primary px-3">{t('retail.purchases.addProduct')}</button>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={fillLow}>{t('retail.orders.fillLow')}</button>
        </form>
        <p className="pos-hint">{t('retail.orders.fillLowHint')}</p>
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
            <div className="pos-card table-responsive mb-3">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>{t('retail.purchases.product')}</th>
                    <th>{t('retail.purchases.quantity')}</th>
                    <th>{t('retail.orders.expectedCost')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.productId} data-testid={`retail-order-line-${l.productId}`}>
                      <td>{l.name}<div className="small text-muted">{t(`retail.unit.${l.unit}`)}</div></td>
                      <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.purchases.qtyOf', { name: l.name })} value={l.quantity} onChange={(e) => change(l.productId, 'quantity', e.target.value)} /></td>
                      <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.purchases.costOf', { name: l.name })} value={l.costPrice} onChange={(e) => change(l.productId, 'costPrice', e.target.value)} /></td>
                      <td className="text-end">
                        <button type="button" className="btn btn-outline-danger btn-sm px-3" aria-label={t('retail.purchases.removeOf', { name: l.name })} onClick={() => setLines((current) => current.filter((x) => x.productId !== l.productId))}>{t('retail.purchases.remove')}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="d-flex flex-wrap align-items-center gap-3">
            <strong className="me-auto" data-testid="retail-order-estimate">{t('retail.orders.estimate', { amount: formatMoney(estimate) })}</strong>
            <button type="submit" className="btn btn-primary px-4" disabled={busy}>{t('retail.orders.saveDraft')}</button>
          </div>
          {error && <p className="text-danger mt-2 mb-0" role="alert">{error}</p>}
        </form>
      </main>
    );
  }

  if (view === 'detail' && order) {
    return (
      <main className="pos-page">
        <div className="pos-page-head d-flex flex-wrap align-items-center gap-2">
          <h1 className="mb-0 me-auto">{t('retail.orders.detailTitle', { number: order.number, supplier: order.supplier })}</h1>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={backToList}>{t('retail.purchases.back')}</button>
        </div>
        <p className="mb-2" data-testid="retail-order-status">
          {t(`retail.orders.status.${order.status}`)}
          {order.expectedOn ? ` · ${t('retail.orders.by', { date: showDay(order.expectedOn) })}` : ''}
          {order.supplierPhone ? ` · ${order.supplierPhone}` : ''}
          {order.note ? ` · ${order.note}` : ''}
        </p>
        <div className="d-flex flex-wrap gap-2 mb-3">
          {order.status === 'draft' && <button type="button" className="btn btn-outline-secondary px-3" onClick={() => startEdit(order)}>{t('retail.orders.edit')}</button>}
          {isOpen(order.status) && <button type="button" className="btn btn-primary px-3" disabled={busy} onClick={sendOrder}>{t(order.status === 'draft' ? 'retail.orders.send' : 'retail.orders.shareAgain')}</button>}
          {isOpen(order.status) && <button type="button" className="btn btn-outline-primary px-3" onClick={startReceive}>{t('retail.orders.receive')}</button>}
          {isOpen(order.status) && <button type="button" className="btn btn-outline-danger px-3" onClick={() => setClosing(true)}>{t('retail.orders.close')}</button>}
        </div>
        {error && <p className="text-danger" role="alert">{error}</p>}
        {order.sharing && (
          <div className="pos-card p-3 mb-3" data-testid="retail-order-share">
            <p className="mb-2">{t('retail.orders.shareHint')}</p>
            <label htmlFor="retail-order-text" className="visually-hidden">{t('retail.orders.text')}</label>
            <textarea id="retail-order-text" className="form-control mb-2" rows={6} readOnly value={order.text} />
            <div className="d-flex flex-wrap gap-2">
              <a className="btn btn-success px-3" href={whatsappLink(order.supplierPhone, order.text)} target="_blank" rel="noreferrer">{t('retail.orders.whatsapp')}</a>
              <a className="btn btn-outline-secondary px-3" href={smsLink(order.supplierPhone, order.text)}>{t('retail.orders.sms')}</a>
              <button type="button" className="btn btn-outline-secondary px-3" onClick={copyText}>{t('retail.orders.copy')}</button>
            </div>
          </div>
        )}
        <div className="pos-card table-responsive mb-3">
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('retail.purchases.product')}</th>
                <th className="text-end">{t('retail.orders.ordered')}</th>
                <th className="text-end">{t('retail.orders.received')}</th>
                <th className="text-end">{t('retail.orders.left')}</th>
                <th className="text-end">{t('retail.orders.expectedCost')}</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((l) => (
                <tr key={l.productId} data-testid={`retail-order-detail-${l.productId}`}>
                  <td>{l.name}</td>
                  <td className="text-end">{`${formatQty(l.quantity, l.unit)} ${t(`retail.unit.${l.unit}`)}`}</td>
                  <td className="text-end">{formatQty(l.received, l.unit)}</td>
                  <td className="text-end">{formatQty(l.left, l.unit)}</td>
                  <td className="text-end">{l.costPrice == null ? '' : formatMoney(l.costPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <strong className="d-block mb-3">{t('retail.orders.estimate', { amount: formatMoney(order.total) })}</strong>
        {order.deliveries.length > 0 && (
          <div>
            <h2 className="h5">{t('retail.orders.deliveries')}</h2>
            <ul className="list-unstyled mb-0">
              {order.deliveries.map((d) => (
                <li key={d.id} data-testid={`retail-order-delivery-${d.id}`}>{t('retail.orders.delivery', { billNo: d.billNo, date: showDate(d.billDate), amount: formatMoney(d.total) })}</li>
              ))}
            </ul>
          </div>
        )}

        <FormDialog
          open={receive !== null}
          size="wide"
          title={t('retail.orders.receiveTitle', { number: order.number, supplier: order.supplier })}
          submitLabel={t('retail.orders.receiveSave')}
          busy={busy}
          error={receive?.error || undefined}
          onCancel={() => setReceive(null)}
          onSubmit={saveReceive}
        >
          {receive && (
            <div>
              <div className="row g-3 mb-3">
                <div className="col-md-4">
                  <Field id="retail-receive-billno" label={t('retail.purchases.billNo')}>
                    <input id="retail-receive-billno" className="form-control" maxLength={40} value={receive.form.billNo} onChange={(e) => setReceive((r) => ({ ...r, form: { ...r.form, billNo: e.target.value } }))} />
                  </Field>
                </div>
                <div className="col-md-3">
                  <Field id="retail-receive-date" label={t('retail.purchases.date')}>
                    <input id="retail-receive-date" type="date" className="form-control" max={today()} value={receive.form.billDate} onChange={(e) => setReceive((r) => ({ ...r, form: { ...r.form, billDate: e.target.value } }))} />
                  </Field>
                </div>
                <div className="col-md-5">
                  <Field id="retail-receive-note" label={t('retail.purchases.note')}>
                    <input id="retail-receive-note" className="form-control" maxLength={200} value={receive.form.note} onChange={(e) => setReceive((r) => ({ ...r, form: { ...r.form, note: e.target.value } }))} />
                  </Field>
                </div>
              </div>
              <p className="pos-hint">{t('retail.orders.receiveHint')}</p>
              <div className="table-responsive">
                <table className="table table-sm align-middle mb-0">
                  <thead>
                    <tr>
                      <th>{t('retail.purchases.product')}</th>
                      <th className="text-end">{t('retail.orders.left')}</th>
                      <th>{t('retail.orders.came')}</th>
                      <th>{t('retail.purchases.cost')}</th>
                      <th>{t('retail.purchases.mrp')}</th>
                      <th>{t('retail.batch.batchNo')}</th>
                      <th>{t('retail.batch.expiry')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {receive.lines.map((l) => (
                      <tr key={l.productId} data-testid={`retail-receive-line-${l.productId}`}>
                        <td>{l.name}</td>
                        <td className="text-end">{formatQty(l.left, l.unit)}</td>
                        <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.orders.cameOf', { name: l.name })} value={l.quantity} onChange={(e) => changeReceive(l.productId, 'quantity', e.target.value)} /></td>
                        <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.purchases.costOf', { name: l.name })} value={l.costPrice} onChange={(e) => changeReceive(l.productId, 'costPrice', e.target.value)} /></td>
                        <td><input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.purchases.mrpOf', { name: l.name })} value={l.mrp} onChange={(e) => changeReceive(l.productId, 'mrp', e.target.value)} /></td>
                        <td><input className="form-control form-control-sm" maxLength={40} aria-label={t('retail.batch.batchOf', { name: l.name })} value={l.batchNo ?? ''} onChange={(e) => changeReceive(l.productId, 'batchNo', e.target.value)} /></td>
                        <td><input type="date" className="form-control form-control-sm" aria-label={t('retail.batch.expiryOf', { name: l.name })} value={l.expiryDate ?? ''} onChange={(e) => changeReceive(l.productId, 'expiryDate', e.target.value)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </FormDialog>

        <FormDialog
          open={closing}
          title={t('retail.orders.closeTitle', { number: order.number })}
          submitLabel={t('retail.orders.close')}
          onCancel={() => setClosing(false)}
          onSubmit={closeOrder}
        >
          <p className="mb-0">{t(order.lines.some((l) => Number(l.received) > 0) ? 'retail.orders.closeKeeps' : 'retail.orders.closeCancels')}</p>
        </FormDialog>
      </main>
    );
  }

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.orders.title')}</h1>
        {loadState === 'ready' && <button type="button" className="btn btn-primary px-3" onClick={startNew}>{t('retail.orders.add')}</button>}
      </div>
      <p className="pos-hint">{t('retail.orders.hint')}</p>
      <div className="d-flex align-items-center gap-2 mb-3">
        <label htmlFor="retail-order-filter" className="form-label mb-0">{t('retail.orders.show')}</label>
        <select id="retail-order-filter" className="form-select w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">{t('retail.orders.filterOpen')}</option>
          <option value="all">{t('retail.orders.filterAll')}</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{t(`retail.orders.status.${s}`)}</option>)}
        </select>
      </div>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t('retail.orders.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <div className="pos-card table-responsive">
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('retail.orders.number')}</th>
                <th>{t('retail.purchases.supplier')}</th>
                <th>{t('retail.orders.statusLabel')}</th>
                <th>{t('retail.orders.expectedOn')}</th>
                <th className="text-end">{t('retail.purchases.lines')}</th>
                <th className="text-end">{t('retail.orders.estimateLabel')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={`retail-order-${r.id}`}>
                  <td className="text-nowrap">{`PO-${r.number}`}</td>
                  <td>{r.supplier}</td>
                  <td>{t(`retail.orders.status.${r.status}`)}</td>
                  <td className="text-nowrap">{showDay(r.expectedOn)}</td>
                  <td className="text-end">{r.lineCount}</td>
                  <td className="text-end">{formatMoney(r.total)}</td>
                  <td className="text-end">
                    <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.orders.openOf', { number: r.number, supplier: r.supplier })} onClick={() => openOrder(r.id)}>{t('retail.purchases.open')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
