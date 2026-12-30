import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import StateMessage from '../ui/StateMessage';
import DialogHeader from '../ui/DialogHeader';
import Icon from '../ui/Icon';
import BillDialog from './BillDialog';
import MoveItemsDialog from './MoveItemsDialog';
import SettleDialog from './SettleDialog';
import { formatMoney, minutesSince } from '../ui/format';
import { MENU_ROLES } from '../modules/roles';
import { groupTables, tileActions, NETWORK_RETRIES } from './tableSections';
import './POSMenu.css';
import './TableViewPage.css';

// TBL1 (Mahesh, 13 Dec 2026): every table of the business on one screen, grouped by floor or section, like the table
// view of other billing apps. A tile shows how long the table has been running and its amount so far; tapping it opens
// the POS with that table chosen. The small icons under it see the order, print the bill, take payment or free a paid table.
const LEGEND = [
  { status: 'Free', label: 'tableView.free' },
  { status: 'Occupied', label: 'tableView.running' },
  { status: 'Billed', label: 'tableView.billed' },
  { status: 'Paid', label: 'tableView.paid' },
];

export default function TableViewPage() {
  const t = useT();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const auth = useAuth();
  const roles = auth?.user?.roles ?? [];
  const [tables, setTables] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [billOrderId, setBillOrderId] = useState(null);
  const [moveOrderId, setMoveOrderId] = useState(null);
  const [settleOrderId, setSettleOrderId] = useState(null);
  const [peek, setPeek] = useState(null); // { table, state: loading | ready | error, order }
  const [, setTick] = useState(0);

  // silent: a refresh after a change keeps the tiles on screen and keeps the last list if it fails.
  // TABLE2: a short network drop showed "Something went wrong" at once; the load now tries twice more (after 3 and 6
  // seconds) when the server could not be reached at all. An answer from the server (403, 500) is shown at once.
  const load = useCallback(async (silent) => {
    if (silent !== true) setLoadState('loading');
    for (let attempt = 0; ; attempt += 1) {
      try {
        const res = await fetch('/api/tables');
        if (res.ok) {
          setTables(await res.json());
          setLoadState('ready');
        } else if (res.status === 403) {
          const body = await res.json().catch(() => null);
          setBlocked(body?.message || '');
          setLoadState('blocked');
        } else if (silent !== true) {
          setLoadState('error');
        }
        return;
      } catch {
        if (silent === true) return;
        if (attempt >= NETWORK_RETRIES.length) {
          setLoadState('error');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, NETWORK_RETRIES[attempt]));
      }
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live: the tiles change as soon as an order is placed, changed, billed or paid anywhere.
  useEffect(() => {
    const connection = new signalR.HubConnectionBuilder().withUrl('/orderHub').withAutomaticReconnect().build();
    const refresh = () => load(true);
    connection.on('OrderStatusChanged', refresh);
    connection.on('ReceiveNewOrder', refresh);
    connection.on('OrderUpdated', refresh);
    // TABLE2: start again after a network drop at page start (automatic reconnect only helps once connected), and load
    // the tiles again after any reconnect, so nothing is missed while the connection was down.
    let stopped = false;
    connection.onreconnected(refresh);
    // OFFA16a: in the offline app the kitchen on the second phone says it this way.
    window.addEventListener('phone-kitchen', refresh);
    const startLive = (attempt) => connection.start()
      .then(() => { if (attempt > 0) refresh(); })
      .catch((err) => {
        console.error(err);
        if (stopped || attempt >= 5) return undefined;
        return new Promise((resolve) => setTimeout(resolve, 5000)).then(() => (stopped ? undefined : startLive(attempt + 1)));
      });
    const started = startLive(0);
    return () => {
      stopped = true;
      window.removeEventListener('phone-kitchen', refresh);
      started.then(() => connection.stop());
    };
  }, [load]);

  // The minutes on running tiles move on by themselves.
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!peek) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setPeek(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [peek]);

  const viewOrder = async (table) => {
    setPeek({ table, state: 'loading' });
    try {
      const res = await fetch(`/api/orders/${table.orderId}`);
      if (!res.ok) throw new Error('not found');
      const order = await res.json();
      setPeek({ table, state: 'ready', order });
    } catch {
      setPeek({ table, state: 'error' });
    }
  };

  const clearTable = async (table) => {
    const res = await fetch(`/api/tables/${table.id}/clear`, { method: 'POST' }).catch(() => null);
    if (res?.ok) {
      showToast(t('pos.tableCleared', { number: table.tableNumber }));
      load(true);
      return;
    }
    const body = res ? await res.json().catch(() => null) : null;
    showToast(body?.message || t('common.error'), 'error');
  };

  const runAction = (key, table) => {
    if (key === 'view') viewOrder(table);
    else if (key === 'print' || key === 'pay') setBillOrderId(table.orderId);
    else if (key === 'left') clearTable(table);
    else if (key === 'move') setMoveOrderId(table.orderId);
    else if (key === 'settle') setSettleOrderId(table.orderId);
  };

  const groups = groupTables(tables);
  const named = groups.some((g) => g.name);

  const tile = (table) => {
    const status = table.status ?? 'Free';
    const running = status === 'Occupied' || status === 'Billed';
    const actions = tileActions(status, roles).filter((a) => a.key === 'left' || table.orderId);
    return (
      <div key={table.id} className="pos-table-cell">
        <button type="button" className={`pos-table-tile tv-tile pos-tile-${status.toLowerCase()}`}
          aria-label={t('tableView.open', { number: table.tableNumber })} onClick={() => navigate(`/pos?table=${table.id}`)}>
          {running && table.since && <span className="tv-tile-minutes">{t('tableView.minutes', { minutes: minutesSince(table.since) ?? 0 })}</span>}
          <span className="pos-tile-number tv-tile-number">{table.tableNumber}</span>
          {running && table.amount != null && <span className="tv-tile-amount">{formatMoney(table.amount)}</span>}
        </button>
        {actions.length > 0 && (
          <div className="tv-tile-icons">
            {actions.map((a) => {
              const label = t(a.label, { number: table.tableNumber });
              return (
                <button key={a.key} type="button" className="btn btn-outline-secondary btn-sm tv-icon-btn" aria-label={label} title={label}
                  onClick={() => runAction(a.key, table)}>
                  <Icon name={a.icon} />
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('tableView.title')}</h1>
        {loadState !== 'blocked' && (
          <div className="tv-actions">
            <button type="button" className="btn btn-outline-secondary px-3" onClick={() => load(true)}>
              <Icon name="rotate-left" className="me-1" />{t('tableView.refresh')}
            </button>
            <button type="button" className="btn btn-outline-primary px-3" onClick={() => navigate('/pos?type=Takeaway')}>{t('tableView.pickUp')}</button>
            {MENU_ROLES.some((r) => roles.includes(r)) && <Link className="btn btn-primary px-3" to="/admin/tables">{t('tableView.addTable')}</Link>}
          </div>
        )}
      </div>

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && tables.length === 0 && <StateMessage kind="empty" message={t('tableView.empty')} />}

      {loadState === 'ready' && tables.length > 0 && (
        <>
          <ul className="tv-legend" aria-label={t('tableView.legend')}>
            {LEGEND.map((l) => (
              <li key={l.status}><span className={`tv-swatch pos-tile-${l.status.toLowerCase()}`} aria-hidden="true" />{t(l.label)}</li>
            ))}
          </ul>
          {groups.map((g) => (
            <section key={g.name || '-'} className="tv-section" aria-label={g.name || t('tableView.otherTables')}>
              {named && <h2>{g.name || t('tableView.otherTables')}</h2>}
              <div className="pos-table-tiles tv-tiles">{g.tables.map(tile)}</div>
            </section>
          ))}
        </>
      )}

      <BillDialog orderId={billOrderId} onClose={() => { setBillOrderId(null); load(true); }} onChanged={() => load(true)} />
      <MoveItemsDialog orderId={moveOrderId} onClose={() => setMoveOrderId(null)} onMoved={() => load(true)} />
      <SettleDialog orderId={settleOrderId} onClose={() => setSettleOrderId(null)} onSettled={() => load(true)} />

      {peek && (
        <div className="pos-overlay" role="presentation" onClick={() => setPeek(null)}>
          <div className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="tv-order-title" onClick={(e) => e.stopPropagation()}>
            <DialogHeader id="tv-order-title" onClose={() => setPeek(null)}
              title={t('tableView.orderTitle', { number: peek.table.tableNumber, token: peek.table.tokenNumber ?? '' })} />
            {peek.state === 'loading' && <StateMessage kind="loading" />}
            {peek.state === 'error' && <StateMessage kind="error" onRetry={() => viewOrder(peek.table)} />}
            {peek.state === 'ready' && (
              <>
                <ul className="tv-order-lines">
                  {(peek.order.items ?? []).map((i) => (
                    <li key={i.id}>
                      <span>{i.quantity} x {i.itemName}</span>
                      <span>{formatMoney(Math.round(Number(i.quantity) * Number(i.unitPrice) * 100) / 100)}</span>
                    </li>
                  ))}
                </ul>
                {peek.table.amount != null && (
                  <div className="tv-order-total"><span>{t('tableView.total')}</span><span>{formatMoney(peek.table.amount)}</span></div>
                )}
                <button type="button" className="btn btn-primary" onClick={() => navigate(`/pos?table=${peek.table.id}`)}>{t('tableView.addItems')}</button>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
