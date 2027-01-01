import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import { useAuth } from '../AuthContext';
import { LanguageSwitch, useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { HelpButton } from '../help/HelpBox';
import StateMessage from '../ui/StateMessage';
import { useCapabilities } from '../CapabilityContext';
import { formatTimer, kitchenStage, LATE_AFTER_MIN, minutesSince, parseServerDate } from '../ui/format';
import { useWakeLock } from '../ui/useWakeLock';
import { READY_SHOWN_MS } from './TokenDisplay';
import { orderWhere } from './orderWhere';
import './KitchenDisplay.css';

const ACTIVE = ['Received', 'Preparing'];
const KITCHEN_STATES = [...ACTIVE, 'Ready'];
const POS_ROLES = ['cashier', 'manager', 'admin'];
const STATION_KEY = 'pos.kitchenStation';

// Which station this screen shows is remembered on this device: 'all', 'main' (items without a station) or a station id.
function readStation() {
  try {
    return localStorage.getItem(STATION_KEY) || 'all';
  } catch {
    return 'all';
  }
}

function itemsFor(order, station) {
  const items = order.items ?? [];
  if (station === 'all') return items;
  if (station === 'main') return items.filter((i) => !i.stationId);
  return items.filter((i) => String(i.stationId) === station);
}

// KDS4: the newest round on an order (1 when it has no later rounds).
function lastRoundOf(order) {
  return Math.max(1, ...(order?.items ?? []).map((i) => i.round ?? 1));
}

// KDS4: the server keeps no time per round, so a new round restarts the ticket's timer on this screen.
function withRound(old, order) {
  const roundAt = lastRoundOf(order) > lastRoundOf(old) ? new Date().toISOString() : old.roundAt;
  return { ...old, ...order, roundAt };
}

function cameBack(order) {
  const at = new Date().toISOString();
  return { ...order, createdAt: order.createdAt ?? at, roundAt: lastRoundOf(order) > 1 ? at : undefined };
}

const KitchenDisplay = () => {
  const t = useT();
  const auth = useAuth();
  const { showToast } = useToast();
  const { has } = useCapabilities();
  const tokensOn = has('tokens');
  // KDS2: TV remote / keyboard. Tickets are focusable; these refs let the key handler see the latest list.
  const gridRef = useRef(null);
  const lastIndex = useRef(0);
  const sortedRef = useRef([]);
  const busyRef = useRef(null);
  const setStatusRef = useRef(null);
  useWakeLock();
  const [orders, setOrders] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState(null);
  const [callingId, setCallingId] = useState(null);
  const [handingId, setHandingId] = useState(null);
  // KDSR2: the owner's "Show ready tokens for" minutes (Settings), the same as the token screen.
  const [readyMs, setReadyMs] = useState(READY_SHOWN_MS);
  // TOUCH1: Settings > Touch size Large gives wider tickets and bigger buttons.
  const [touch, setTouch] = useState('normal');
  // KDS4: the owner's "Late after" minutes (Settings): orange from it, red from twice it.
  const [lateAfter, setLateAfter] = useState(LATE_AFTER_MIN);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch('/api/store/settings');
        const data = res?.ok ? await res.json() : null;
        if (live && Number(data?.readyTokenMinutes) > 0) setReadyMs(Number(data.readyTokenMinutes) * 60000);
        if (live && data?.touchSize === 'large') setTouch('large');
        if (live && Number(data?.lateAfterMinutes) > 0) setLateAfter(Number(data.lateAfterMinutes));
      } catch {
        // keep 15 minutes
      }
    })();
    return () => { live = false; };
  }, []);
  const loaded = useRef(false);
  const tRef = useRef(t);
  const ordersRef = useRef([]);
  const [stations, setStations] = useState([]);
  const [station, setStation] = useState(readStation);

  useEffect(() => {
    let alive = true;
    fetch('/api/stations')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (alive) setStations(Array.isArray(data) ? data.filter((s) => s && typeof s.name === 'string') : []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const chooseStation = (value) => {
    setStation(value);
    try {
      localStorage.setItem(STATION_KEY, value);
    } catch {
      // This device cannot remember the choice; it still works until the page is reloaded.
    }
  };

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/orders');
      if (!res.ok) throw new Error('load failed');
      const data = await res.json();
      setOrders(data.filter((o) => KITCHEN_STATES.includes(o.status)));
      loaded.current = true;
      setLoadState('ready');
    } catch {
      if (!loaded.current) setLoadState('error');
    }
  }, []);

  useEffect(() => {
    fetchOrders();
    const connection = new signalR.HubConnectionBuilder().withUrl('/orderHub').withAutomaticReconnect().build();
    connection.on('ReceiveNewOrder', (order) => {
      setOrders((prev) => (prev.some((o) => o.id === order.id)
        ? prev
        : [...prev, { ...order, createdAt: order.createdAt ?? new Date().toISOString() }]));
    });
    connection.on('OrderUpdated', (order) => {
      setOrders((prev) => {
        if (prev.some((o) => o.id === order.id)) return prev.map((o) => (o.id === order.id ? withRound(o, order) : o));
        // A new round on an order that was already Ready brings it back to this screen.
        return ACTIVE.includes(order.status) ? [...prev, cameBack(order)] : prev;
      });
    });
    connection.on('OrderStatusChanged', (data) => {
      // A merged order is not cancelled for the kitchen: its items moved to the other token.
      if (data.status === 'Cancelled' && !data.mergedInto && ordersRef.current.some((o) => o.id === data.orderId)) {
        showToast(tRef.current('kitchen.cancelled', { token: data.tokenNumber }), 'error');
      }
      if (KITCHEN_STATES.includes(data.status)) {
        setOrders((prev) => prev.map((o) => (o.id === data.orderId
          ? { ...o, status: data.status, version: data.version ?? o.version, readyAt: data.status === 'Ready' ? (o.readyAt ?? new Date().toISOString()) : null }
          : o)));
      } else {
        setOrders((prev) => prev.filter((o) => o.id !== data.orderId));
      }
    });
    connection.onreconnecting(() => setLive(false));
    connection.onreconnected(() => {
      setLive(true);
      fetchOrders();
    });
    connection.onclose(() => setLive(false));
    const started = connection.start()
      .then(() => setLive(true))
      .catch((err) => {
        console.error(err);
        setLive(false);
      });
    return () => {
      started.then(() => connection.stop());
    };
  }, [fetchOrders, showToast]);

  // KDS4: the MM:SS timers tick every second.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const setStatus = async (order, status) => {
    setBusyId(order.id);
    try {
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, version: order.version }),
      });
      if (res.status === 409) {
        await fetchOrders();
        throw new Error('changed');
      }
      if (!res.ok) throw new Error('update failed');
      setOrders((prev) => prev.map((o) => (o.id === order.id
        ? { ...o, status, version: Math.max(o.version ?? 0, (order.version ?? 0) + 1), readyAt: status === 'Ready' ? new Date().toISOString() : null }
        : o)));
    } catch {
      showToast(t('kitchen.markFailed', { token: order.tokenNumber }), 'error');
    } finally {
      setBusyId(null);
    }
  };

  // KDSR1: the customer has the food: Handed over (takeaway, order completed) or Food delivered (dine-in, served;
  // the table stays busy until the bill is paid). Same as the Orders page. The token then leaves the token screen.
  const handOver = async (order) => {
    setHandingId(order.id);
    try {
      const status = order.orderType === 'DineIn' ? 'Served' : 'Completed';
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, version: order.version }),
      });
      if (res.status === 409) {
        await fetchOrders();
        throw new Error('changed');
      }
      if (!res.ok) throw new Error('failed');
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      showToast(t(order.orderType === 'DineIn' ? 'orders.servedToast' : 'orders.doneToast', { token: order.tokenNumber }));
    } catch {
      showToast(t('common.error'), 'error');
    } finally {
      setHandingId(null);
    }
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

  // A station that was removed or switched off falls back to showing everything.
  const shown = stations.length === 0 ? 'all'
    : (station === 'all' || station === 'main' || stations.some((s) => String(s.id) === station) ? station : 'all');
  const sorted = [...orders].filter((o) => ACTIVE.includes(o.status) && (shown === 'all' || itemsFor(o, shown).length > 0)).sort(
    (a, b) => (parseServerDate(a.createdAt)?.getTime() ?? 0) - (parseServerDate(b.createdAt)?.getTime() ?? 0),
  );
  // KDSR1: a ready token leaves this list when it leaves the token screen (15 minutes after Ready), so the kitchen
  // never calls a token the customers no longer see.
  const readyOrders = [...orders].filter((o) => o.status === 'Ready' && (shown === 'all' || itemsFor(o, shown).length > 0)
    && now - (parseServerDate(o.readyAt ?? o.createdAt)?.getTime() ?? now) < readyMs).sort(
    (a, b) => (parseServerDate(b.readyAt ?? b.createdAt)?.getTime() ?? 0) - (parseServerDate(a.readyAt ?? a.createdAt)?.getTime() ?? 0),
  );
  const user = auth?.user;
  const canUsePos = user && POS_ROLES.some((r) => user.roles.includes(r));
  sortedRef.current = sorted;
  busyRef.current = busyId;
  setStatusRef.current = setStatus;
  const sortedIds = sorted.map((o) => o.id).join(',');

  const ticketEls = () => Array.from(gridRef.current?.querySelectorAll('.kds-ticket') ?? []);
  const focusTicket = (index) => {
    const list = ticketEls();
    if (list.length === 0) return;
    const n = Math.max(0, Math.min(index, list.length - 1));
    list[n].focus();
    lastIndex.current = n;
  };
  const focusTicketRef = useRef(focusTicket);
  focusTicketRef.current = focusTicket;

  // Remote / keyboard: arrows move between tickets, Enter (remote OK) = tap the ticket's next step, 1-9 jump to a ticket.
  // Nothing happens while a dialog is open or a text box / picker has focus.
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
      const el = document.activeElement;
      if (el && (el.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName))) return;
      const list = Array.from(gridRef.current?.querySelectorAll('.kds-ticket') ?? []);
      if (list.length === 0) return;
      const onTicket = e.target?.closest ? e.target.closest('.kds-ticket') : null;
      const current = list.indexOf(onTicket);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        focusTicketRef.current(current < 0 ? 0 : current + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        focusTicketRef.current(current < 0 ? 0 : current - 1);
      } else if (/^[1-9]$/.test(e.key)) {
        const n = Number(e.key) - 1;
        if (n < list.length) focusTicketRef.current(n);
      } else if (e.key === 'Enter' && current >= 0 && e.target === list[current]) {
        const order = sortedRef.current.find((o) => String(o.id) === list[current].dataset.orderId);
        if (!order || busyRef.current === order.id) return;
        e.preventDefault();
        setStatusRef.current(order, order.status === 'Preparing' ? 'Ready' : 'Preparing');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // The first ticket gets focus when the page opens; when the focused ticket leaves, the next one gets it.
  useEffect(() => {
    if (loadState !== 'ready') return;
    const el = document.activeElement;
    if (el && el !== document.body) return;
    if (document.querySelector('[role="dialog"], dialog[open]')) return;
    focusTicketRef.current(lastIndex.current);
  }, [sortedIds, loadState]);

  return (
    <div className={`kds${touch === 'large' ? ' kds-touch-large' : ''}`}>
      <header className="kds-header">
        <h1>{t('kitchen.title')}</h1>
        <span className="kds-count">{t('kitchen.waitingCount', { count: sorted.length })}</span>
        {stations.length > 0 && (
          <div className="kds-station-pick">
            <label htmlFor="kds-station">{t('kitchen.station')}</label>
            <select id="kds-station" value={shown} onChange={(e) => chooseStation(e.target.value)}>
              <option value="all">{t('kitchen.allStations')}</option>
              <option value="main">{t('kitchen.mainKitchen')}</option>
              {stations.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
            </select>
          </div>
        )}
        <span className={`kds-live${live ? '' : ' off'}`}>
          <span className="kds-dot" aria-hidden="true" />
          {live ? t('kitchen.live') : t('kitchen.offline')}
        </span>
        <LanguageSwitch />
        <HelpButton className="" />
        {canUsePos && <Link to="/pos" className="kds-back">{t('kitchen.backToPos')}</Link>}
      </header>

      <div className="kds-legend" aria-label={t('kitchen.legend')}>
        {has('tables') && <span className="kds-type kds-type-dine-in">{t('kitchen.dineIn')}</span>}
        <span className="kds-type kds-type-takeaway">{t('kitchen.takeaway')}</span>
        <span className="kds-legend-late">{t('kitchen.legendLate', { minutes: lateAfter })}</span>
        <span className="kds-legend-very-late">{t('kitchen.legendVeryLate', { minutes: lateAfter * 2 })}</span>
      </div>

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={fetchOrders} />}
      {loadState === 'ready' && sorted.length === 0 && <StateMessage kind="empty" message={t('kitchen.empty')} />}

      <div className="kds-grid" ref={gridRef}>
        {sorted.map((order, index) => {
          // KDS4: the timer runs from the order or its newest round; orange at the owner's Late after, red at twice it.
          const since = order.roundAt ?? order.createdAt;
          const minutes = minutesSince(since, now);
          const stage = kitchenStage(minutes, lateAfter);
          const timer = formatTimer(since, now);
          const cooking = order.status === 'Preparing';
          const lastRound = lastRoundOf(order);
          const dineIn = order.orderType !== 'Takeaway';
          const where = orderWhere(t, order);
          return (
            <article
              key={order.id}
              className={`kds-ticket kds-${stage}`}
              aria-label={t('kitchen.ticket', { token: order.tokenNumber })}
              tabIndex={0}
              data-order-id={order.id}
              onFocus={(e) => { if (e.target === e.currentTarget) lastIndex.current = index; }}
            >
              <div className="kds-ticket-head">
                <div>
                  <div className="kds-token">{order.tokenNumber}</div>
                  <div className={`kds-table${order.orderType === 'Takeaway' ? ' kds-takeaway' : ''}`}>{where}</div>
                </div>
                <div className="kds-tags">
                  <span className={`kds-type kds-type-${dineIn ? 'dine-in' : 'takeaway'}`}>{t(dineIn ? 'kitchen.dineIn' : 'kitchen.takeaway')}</span>
                  <span className="kds-kot">{t('kitchen.kotNo', { token: order.tokenNumber, round: lastRound })}</span>
                  <span className="kds-stage">{t(`kitchen.${stage}`, { time: timer })}</span>
                  {cooking && <span className="kds-cooking">{t('kitchen.cooking')}</span>}
                </div>
              </div>
              {order.takenBy && <div className="kds-by">{t('kitchen.placedBy', { name: order.takenBy })}</div>}
              <ul className="kds-items">
                {itemsFor(order, shown).map((item, i) => (
                  <li key={item.id ?? i}>
                    <span>{item.quantity} x {item.itemName ?? item.name}</span>
                    {shown === 'all' && item.stationName && <span className="kds-station">{item.stationName}</span>}
                    {lastRound > 1 && (item.round ?? 1) === lastRound && <span className="kds-new-round">{t('kitchen.newRound', { round: lastRound })}</span>}
                    {item.options && <span className="kds-note">+ {item.options}</span>}
                    {item.includes && <span className="kds-note">= {item.includes}</span>}
                    {item.note && <span className="kds-note">{item.note}</span>}
                  </li>
                ))}
              </ul>
              <div className="kds-actions">
                {!cooking && (
                  <button type="button" className="kds-start" disabled={busyId === order.id} onClick={() => setStatus(order, 'Preparing')}>
                    {t('kitchen.startCooking')}
                  </button>
                )}
                <button type="button" className="kds-ready" disabled={busyId === order.id} onClick={() => setStatus(order, 'Ready')}>
                  {t('kitchen.markReady')}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {loadState === 'ready' && tokensOn && readyOrders.length > 0 && (
        <section className="kds-ready-strip" aria-label={t('kitchen.readyTokens')}>
          <h2>{t('kitchen.readyTokens')}</h2>
          <ul className="kds-ready-list">
            {readyOrders.map((order) => (
              <li key={order.id} className="kds-ready-item">
                <span className="kds-ready-token">{t('kitchen.ticket', { token: order.tokenNumber })}</span>
                <button type="button" className="kds-call-again" disabled={callingId === order.id} onClick={() => callAgain(order)}>
                  {t('tokens.callAgain')}
                </button>
                <button type="button" className="kds-handed-over" disabled={handingId === order.id} onClick={() => handOver(order)}>
                  {order.orderType === 'DineIn' ? t('orders.served') : t('orders.collected')}
                </button>
                {/* KBACK1: Ready was pressed by mistake. */}
                <button type="button" className="kds-call-again" disabled={busyId === order.id} onClick={() => setStatus(order, 'Preparing')}>
                  {t('kitchen.notReady')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export default KitchenDisplay;
