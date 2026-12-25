import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import BillDialog from './BillDialog';
import SettleDialog from './SettleDialog';
import FindBill from './FindBill';
import StateMessage from '../ui/StateMessage';
import Pager, { usePaged } from '../ui/Pager';
import RowMenu from '../ui/RowMenu';
import { formatMoney, parseServerDate } from '../ui/format';
import CardTable from '../ui/CardTable';
import { useCapabilities } from '../CapabilityContext';
import { printDocument } from '../print/directPrint';
import { orderWhere } from './orderWhere';
import './OrderHistory.css';
import './posKeys.css';
import { orderKeyAction } from './dialogKeys';
import AdvanceOrdersTab, { OrdersViewSwitch } from './AdvanceOrdersTab';
import { useAdvanceOn } from './advanceOrders';

const REASONS = ['reasonCustomerLeft', 'reasonWrongOrder', 'reasonOutOfStock', 'reasonOther'];
const OPEN = ['Received', 'Preparing', 'Ready', 'Served'];
// Served / Collected at any stage: some kitchens do not use the kitchen screen, so orders never show Ready.
const CAN_FINISH = ['Received', 'Preparing', 'Ready'];

// Works with both item shapes: items (itemName, unitPrice) and menuItems (name, price)
const getItems = (order) =>
  (order.items ?? order.menuItems ?? []).map((i) => ({
    name: i.itemName ?? i.name,
    quantity: i.quantity ?? 1,
    price: Number(i.unitPrice ?? i.price ?? 0),
    note: i.note,
  }));

const OrderHistory = () => {
  const t = useT();
  const { showToast } = useToast();
  const { has } = useCapabilities();
  // FIX10: simple counter shops without a kitchen screen or tokens complete orders on full payment, so no Handed over or KOT buttons.
  const showKitchenOrTokens = has('kitchen-screen') || has('tokens');
  const tokensOn = has('tokens');
  const [orders, setOrders] = useState([]);
  const [callingId, setCallingId] = useState(null);
  const [loadState, setLoadState] = useState('loading');
  // ADV1b: /orders?view=advance opens the Advance orders tab.
  const advanceOn = useAdvanceOn();
  const [view, setView] = useState(() => (new URLSearchParams(window.location.search).get('view') === 'advance' ? 'advance' : 'orders'));
  const showView = (next) => {
    setView(next);
    window.history.replaceState(null, '', next === 'advance' ? '/orders?view=advance' : '/orders');
  };
  const [date, setDate] = useState('');
  const [search, setSearch] = useState('');
  const [cancelling, setCancelling] = useState(null);
  const [reason, setReason] = useState('');
  const [otherReason, setOtherReason] = useState('');
  const [cancelError, setCancelError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [billOrderId, setBillOrderId] = useState(null);
  const [settleOrderId, setSettleOrderId] = useState(null);
  const [finding, setFinding] = useState(false);
  const [moving, setMoving] = useState(null);
  const [moveTables, setMoveTables] = useState([]);
  const [moveTo, setMoveTo] = useState('');
  const [moveError, setMoveError] = useState(null);
  const [merging, setMerging] = useState(null);
  const [mergeFrom, setMergeFrom] = useState('');
  const [splitting, setSplitting] = useState(null);
  const [splitQty, setSplitQty] = useState({});
  const [actionError, setActionError] = useState(null);

  const load = useCallback(async () => {
    setLoadState('loading');
    try {
      const res = await fetch(date ? `/api/orders?date=${date}` : '/api/orders');
      if (!res.ok) throw new Error('load failed');
      setOrders(await res.json());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  // Ready food went to the table (Served) or the customer took it (Collected): the order closes,
  // leaves the token screen and frees its table.
  const markDone = async (order) => {
    try {
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // Dine-in: the food is at the table, the table stays busy until the bill is paid. Takeaway: the customer left.
        body: JSON.stringify({ status: order.orderType === 'DineIn' ? 'Served' : 'Completed', version: order.version }),
      });
      if (!res.ok) throw new Error('failed');
      showToast(t(order.orderType === 'DineIn' ? 'orders.servedToast' : 'orders.doneToast', { token: order.tokenNumber }));
    } catch {
      showToast(t('common.error'), 'error');
    }
    load();
  };

  const callAgain = async (order) => {
    setCallingId(order.id);
    try {
      const res = await fetch(`/api/tokens/${order.id}/call`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data?.message || t('common.error'), 'error');
        return;
      }
      showToast(t('tokens.calledToast', { token: order.tokenNumber }));
    } catch {
      showToast(t('common.error'), 'error');
    } finally {
      setCallingId(null);
    }
  };

  const openCancel = (order) => {
    setCancelling(order);
    setReason('');
    setOtherReason('');
    setCancelError(null);
  };

  const confirmCancel = async () => {
    const text = reason === 'reasonOther' ? otherReason.trim() : reason ? t(`orders.${reason}`) : '';
    if (!text) {
      setCancelError(t('orders.reasonRequired'));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${cancelling.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: text, version: cancelling.version }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setCancelError(data.code === 'cooking-started' ? t('pos.cannotEdit') : t('pos.conflict'));
        load();
        return;
      }
      if (!res.ok) {
        setCancelError(data.message || t('common.error'));
        return;
      }
      showToast(t('orders.cancelledToast', { token: cancelling.tokenNumber }));
      setCancelling(null);
      load();
    } catch {
      setCancelError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  // Guests changed tables: only free tables are offered.
  const openMove = async (order) => {
    setMoving(order);
    setMoveTo('');
    setMoveError(null);
    setMoveTables([]);
    try {
      const res = await fetch('/api/tables');
      if (!res.ok) throw new Error('load failed');
      const list = await res.json();
      setMoveTables(list.filter((tb) => tb.status === 'Free' && tb.id !== order.tableId));
    } catch {
      setMoveError(t('common.error'));
    }
  };

  const confirmMove = async () => {
    if (!moveTo) {
      setMoveError(t('orders.moveChoose'));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${moving.id}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tableId: Number(moveTo), version: moving.version }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setMoveError(t('pos.conflict'));
        load();
        return;
      }
      if (!res.ok) {
        setMoveError(data.message || t('common.error'));
        return;
      }
      showToast(t('orders.moved', { token: moving.tokenNumber, number: data.table?.tableNumber ?? '' }));
      setMoving(null);
      load();
    } catch {
      setMoveError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  // Merge and split: same error handling as the other order changes.
  const postChange = async (url, body, done) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setActionError(data.code === 'billed' ? t('orders.billedFirst') : t('pos.conflict'));
        load();
        return;
      }
      if (!res.ok) {
        setActionError(data.message || t('common.error'));
        return;
      }
      done(data);
      load();
    } catch {
      setActionError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const mergeChoices = merging
    ? orders.filter((o) => o.id !== merging.id && o.orderType === 'DineIn' && OPEN.includes(o.status))
    : [];

  const confirmMerge = () => {
    const from = orders.find((o) => String(o.id) === mergeFrom);
    if (!from) {
      setActionError(t('orders.mergeChoose'));
      return;
    }
    postChange(`/api/orders/${merging.id}/merge`, { fromOrderId: from.id, version: merging.version, fromVersion: from.version }, () => {
      showToast(t('orders.merged', { from: from.tokenNumber, token: merging.tokenNumber }));
      setMerging(null);
    });
  };

  const confirmSplit = () => {
    const lines = Object.entries(splitQty)
      .map(([id, q]) => ({ orderItemId: Number(id), quantity: Number(q) || 0 }))
      .filter((l) => l.quantity > 0);
    if (lines.length === 0) {
      setActionError(t('orders.splitChoose'));
      return;
    }
    postChange(`/api/orders/${splitting.id}/split`, { lines, version: splitting.version }, (data) => {
      showToast(t('orders.splitDone', { token: data.tokenNumber }));
      setSplitting(null);
    });
  };

  const sorted = [...orders].sort(
    (a, b) => (parseServerDate(b.createdAt)?.getTime() ?? 0) - (parseServerDate(a.createdAt)?.getTime() ?? 0),
  );
  // Search by token number, customer name or phone, table, or an item name.
  const query = search.trim().toLowerCase();
  const filtered = query
    ? sorted.filter((o) => [String(o.tokenNumber), o.customerName, o.customerPhone, o.table?.tableNumber, ...(o.items ?? []).map((i) => i.itemName)]
      .some((v) => v != null && String(v).toLowerCase().includes(query)))
    : sorted;
  const { page, pageCount, pageItems, setPage, total, pageSize, setPageSize } = usePaged(filtered, 20, 'orders');
  const pager = <Pager page={page} pageCount={pageCount} total={total} onPage={setPage} pageSize={pageSize} onPageSize={setPageSize} />;

  // KEY1b (Mahesh, 11 Dec): Down from the search box picks the first order, Up/Down move between orders, Enter or B opens
  // the order's bill, H = the green Food delivered / Handed over button. Only what the row's buttons allow; nothing
  // happens while a window is open or while typing.
  const keyRef = useRef(null);
  keyRef.current = (e) => {
    if (document.querySelector('[aria-modal="true"]')) return;
    const action = orderKeyAction(e);
    if (!action) return;
    const rows = [...document.querySelectorAll('tr[data-order-id]')];
    const row = e.target?.closest?.('tr[data-order-id]') ?? null;
    if (action === 'next' || action === 'prev') {
      if (rows.length === 0) return;
      const at = rows.indexOf(row);
      const next = at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + (action === 'next' ? 1 : -1)));
      rows[next].focus();
      e.preventDefault();
      return;
    }
    const order = row ? pageItems.find((o) => String(o.id) === row.dataset.orderId) : null;
    if (!order) return;
    if (action === 'bill' && order.status !== 'Cancelled') {
      e.preventDefault();
      setBillOrderId(order.id);
    } else if (action === 'done' && showKitchenOrTokens && CAN_FINISH.includes(order.status)) {
      e.preventDefault();
      void markDone(order);
    }
  };
  useEffect(() => {
    const onKey = (e) => keyRef.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (view === 'advance') return <AdvanceOrdersTab onShowOrders={() => showView('orders')} />;

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('orders.title')}</h1>
        <div className="d-flex flex-wrap align-items-end gap-2">
          {advanceOn && <OrdersViewSwitch view="orders" onChange={showView} />}
          <div>
            <label htmlFor="orders-search" className="form-label">{t('orders.search')}</label>
            <input id="orders-search" type="search" className="form-control" placeholder={t('orders.searchHint')}
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <label htmlFor="orders-date" className="form-label">{t('orders.date')}</label>
            <input id="orders-date" type="date" className="form-control" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={() => setFinding(true)}>{t('findBill.title')}</button>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={load}>{t('orders.refresh')}</button>
        </div>
      </div>

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && sorted.length === 0 && <StateMessage kind="empty" message={t('orders.empty')} />}
      {loadState === 'ready' && sorted.length > 0 && filtered.length === 0 && <StateMessage kind="empty" message={t('orders.noMatch')} />}
      {loadState === 'ready' && sorted.length > 0 && filtered.length === 0 && <p className="pos-hint text-center">{t('findBill.hint')}</p>}
      {loadState === 'ready' && pager}
      {loadState === 'ready' && filtered.length > 0 && (
        <CardTable>
          <table className="table align-middle">
            <thead>
              <tr>
                <th scope="col">{t('orders.token')}</th>
                <th scope="col">{t('orders.type')}</th>
                <th scope="col">{t('orders.status')}</th>
                <th scope="col">{t('orders.time')}</th>
                <th scope="col">{t('orders.items')}</th>
                <th scope="col" className="text-end">{t('orders.total')}</th>
                <th scope="col"><span className="visually-hidden">{t('staff.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((order) => {
                const items = getItems(order);
                const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
                const created = parseServerDate(order.createdAt);
                const where = orderWhere(t, order);
                return (
                  <tr key={order.id} data-order-id={order.id} tabIndex={0}>
                    <td className="fw-bold">{order.tokenNumber}</td>
                    <td className="text-nowrap">{where}</td>
                    <td>
                      <span className={`pos-status pos-status-${String(order.status).toLowerCase()}`}>{t(`status.${order.status}`)}</span>
                      {order.cancelReason && <div className="pos-hint">{order.cancelReason}</div>}
                    </td>
                    <td className="text-nowrap">{created ? created.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</td>
                    <td>{items.map((i) => `${i.quantity} x ${i.name}${i.note ? ` (${i.note})` : ''}`).join(', ')}</td>
                    <td className="text-end fw-semibold text-nowrap">{formatMoney(total)}</td>
                    <td>
                      {/* One short row: the daily buttons, then More for edit, cancel, move, merge and split. */}
                      <div className="pos-row-actions">
                        {order.status !== 'Cancelled' && (
                          <>
                            <button type="button" className="btn btn-primary btn-sm px-3" onClick={() => setBillOrderId(order.id)}>{t('bill.bill')}</button>
                            {/* SETTLE1: the rider is back with the money; the window says if there is no bill yet or it is paid. */}
                            {order.orderType === 'Delivery' && (
                              <button type="button" className="btn btn-outline-success btn-sm px-3" onClick={() => setSettleOrderId(order.id)}>{t('settle.settle')}</button>
                            )}
                            {showKitchenOrTokens && (
                              <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => printDocument({ kind: 'kot', id: order.id, showToast, t })}>{t('bill.kot')}</button>
                            )}
                          </>
                        )}
                        {tokensOn && order.orderType === 'Takeaway' && order.status === 'Ready' && (
                          <button type="button" className="btn btn-outline-primary btn-sm px-3" disabled={callingId === order.id} onClick={() => callAgain(order)}>
                            {t('tokens.callAgain')}
                          </button>
                        )}
                        {showKitchenOrTokens && CAN_FINISH.includes(order.status) && (
                          <button type="button" className="btn btn-success btn-sm px-3" onClick={() => markDone(order)}>
                            {order.orderType === 'DineIn' ? t('orders.served') : order.orderType === 'Delivery' ? t('orders.sentOut') : t('orders.collected')}
                          </button>
                        )}
                        {(order.status === 'Received' || (order.orderType === 'DineIn' && OPEN.includes(order.status))) && (
                          <RowMenu label={t('orders.more')}>
                            {order.status === 'Received' && (
                              <>
                                <Link className="pos-more-item" to={`/pos?edit=${order.id}`}>{t('orders.edit')}</Link>
                                <button type="button" className="pos-more-item text-danger" onClick={() => openCancel(order)}>{t('orders.cancel')}</button>
                              </>
                            )}
                            {order.orderType === 'DineIn' && OPEN.includes(order.status) && (
                              <>
                                <button type="button" className="pos-more-item" onClick={() => openMove(order)}>{t('orders.move')}</button>
                                <button type="button" className="pos-more-item"
                                  onClick={() => { setMerging(order); setMergeFrom(''); setActionError(null); }}>{t('orders.merge')}</button>
                                <button type="button" className="pos-more-item"
                                  onClick={() => { setSplitting(order); setSplitQty({}); setActionError(null); }}>{t('orders.split')}</button>
                              </>
                            )}
                          </RowMenu>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardTable>
      )}
      {loadState === 'ready' && pageCount > 1 && pager}

      <FormDialog open={!!cancelling} title={t('orders.cancelTitle', { token: cancelling?.tokenNumber ?? '' })} submitLabel={t('orders.cancelConfirm')}
        busy={busy} error={cancelError} onCancel={() => setCancelling(null)} onSubmit={confirmCancel}>
        <div>
          <label htmlFor="cancel-reason" className="form-label">{t('orders.cancelReason')}</label>
          <select id="cancel-reason" className="form-select" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">{t('orders.reasonRequired')}</option>
            {REASONS.map((r) => <option key={r} value={r}>{t(`orders.${r}`)}</option>)}
          </select>
        </div>
        {reason === 'reasonOther' && (
          <div>
            <label htmlFor="cancel-other" className="form-label">{t('orders.otherReason')}</label>
            <input id="cancel-other" className="form-control" maxLength={200} value={otherReason} onChange={(e) => setOtherReason(e.target.value)} />
          </div>
        )}
      </FormDialog>
      {finding && <FindBill onClose={() => setFinding(false)} onOpen={(id) => { setFinding(false); setBillOrderId(id); }} />}
      <BillDialog orderId={billOrderId} onClose={() => setBillOrderId(null)} onChanged={load} />
      <SettleDialog orderId={settleOrderId} onClose={() => setSettleOrderId(null)} onSettled={load} />
      <FormDialog open={!!moving} title={t('orders.moveTitle', { token: moving?.tokenNumber ?? '' })} submitLabel={t('orders.moveConfirm')}
        busy={busy} error={moveError} onCancel={() => setMoving(null)} onSubmit={confirmMove}>
        <div>
          <label htmlFor="move-table" className="form-label">{t('orders.moveTo')}</label>
          <select id="move-table" className="form-select" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
            <option value="">{t('orders.moveChoose')}</option>
            {moveTables.map((tb) => <option key={tb.id} value={tb.id}>{t('pos.tableName', { number: tb.tableNumber })}</option>)}
          </select>
        </div>
      </FormDialog>
      <FormDialog open={!!merging} title={t('orders.mergeTitle', { token: merging?.tokenNumber ?? '' })} submitLabel={t('orders.mergeConfirm')}
        busy={busy} error={actionError} onCancel={() => setMerging(null)} onSubmit={confirmMerge}>
        <div>
          <label htmlFor="merge-from" className="form-label">{t('orders.mergeFrom')}</label>
          <select id="merge-from" className="form-select" value={mergeFrom} onChange={(e) => setMergeFrom(e.target.value)}>
            <option value="">{t('orders.mergeChoose')}</option>
            {mergeChoices.map((o) => (
              <option key={o.id} value={o.id}>{t('orders.mergeOption', { token: o.tokenNumber, number: o.table?.tableNumber ?? o.tableId })}</option>
            ))}
          </select>
        </div>
        <p className="pos-hint mb-0">{t('orders.mergeHint')}</p>
      </FormDialog>
      <FormDialog open={!!splitting} title={t('orders.splitTitle', { token: splitting?.tokenNumber ?? '' })} submitLabel={t('orders.splitConfirm')}
        busy={busy} error={actionError} onCancel={() => setSplitting(null)} onSubmit={confirmSplit}>
        <p className="pos-hint mb-0">{t('orders.splitHint')}</p>
        {(splitting?.items ?? []).map((i) => (
          <div key={i.id} className="d-flex align-items-center justify-content-between gap-3">
            <label htmlFor={`split-${i.id}`} className="mb-0">{`${i.quantity} x ${i.itemName}`}</label>
            <input id={`split-${i.id}`} type="number" min="0" max={i.quantity} inputMode="numeric" className="form-control" style={{ maxWidth: 90 }}
              value={splitQty[i.id] ?? '0'} onChange={(e) => setSplitQty((q) => ({ ...q, [i.id]: e.target.value }))} />
          </div>
        ))}
      </FormDialog>
    </main>
  );
};

export default OrderHistory;
