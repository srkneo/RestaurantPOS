import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import { useAuth } from '../AuthContext';
import { LanguageSwitch, useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { useCapabilities } from '../CapabilityContext';
import { kitchenStage, minutesSince, parseServerDate } from '../ui/format';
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

const KitchenDisplay = () => {
  const t = useT();
  const auth = useAuth();
  const { showToast } = useToast();
  const { has } = useCapabilities();
  const tokensOn = has('tokens');
  const [orders, setOrders] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState(null);
  const [callingId, setCallingId] = useState(null);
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
      setOrders((prev) => (prev.some((o) => o.id === order.id)
        ? prev.map((o) => (o.id === order.id ? { ...o, ...order } : o))
        // A new round on an order that was already Ready brings it back to this screen.
        : (ACTIVE.includes(order.status) ? [...prev, { ...order, createdAt: order.createdAt ?? new Date().toISOString() }] : prev)));
    });
    connection.on('OrderStatusChanged', (data) => {
      // A merged order is not cancelled for the kitchen: its items moved to the other token.
      if (data.status === 'Cancelled' && !data.mergedInto && ordersRef.current.some((o) => o.id === data.orderId)) {
        showToast(tRef.current('kitchen.cancelled', { token: data.tokenNumber }), 'error');
      }
      if (KITCHEN_STATES.includes(data.status)) {
        setOrders((prev) => prev.map((o) => (o.id === data.orderId
          ? { ...o, status: data.status, version: data.version ?? o.version, readyAt: data.status === 'Ready' ? (o.readyAt ?? new Date().toISOString()) : o.readyAt }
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

  // Refresh the wait times every 30 seconds.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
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
        ? { ...o, status, version: Math.max(o.version ?? 0, (order.version ?? 0) + 1), readyAt: status === 'Ready' ? new Date().toISOString() : o.readyAt }
        : o)));
    } catch {
      showToast(t('kitchen.markFailed', { token: order.tokenNumber }), 'error');
    } finally {
      setBusyId(null);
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
  const readyOrders = [...orders].filter((o) => o.status === 'Ready' && (shown === 'all' || itemsFor(o, shown).length > 0)).sort(
    (a, b) => (parseServerDate(b.readyAt ?? b.createdAt)?.getTime() ?? 0) - (parseServerDate(a.readyAt ?? a.createdAt)?.getTime() ?? 0),
  );
  const user = auth?.user;
  const canUsePos = user && POS_ROLES.some((r) => user.roles.includes(r));

  return (
    <div className="kds">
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
        {canUsePos && <Link to="/pos" className="kds-back">{t('kitchen.backToPos')}</Link>}
      </header>

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={fetchOrders} />}
      {loadState === 'ready' && sorted.length === 0 && <StateMessage kind="empty" message={t('kitchen.empty')} />}

      <div className="kds-grid">
        {sorted.map((order) => {
          const minutes = minutesSince(order.createdAt, now);
          const stage = kitchenStage(minutes);
          const cooking = order.status === 'Preparing';
          const lastRound = Math.max(1, ...(order.items ?? []).map((i) => i.round ?? 1));
          const where = order.orderType === 'Takeaway'
            ? t('pos.takeawayName', { name: order.customerName || '' })
            : t('pos.tableName', { number: order.table?.tableNumber ?? order.tableId });
          return (
            <article key={order.id} className={`kds-ticket kds-${stage}`} aria-label={t('kitchen.ticket', { token: order.tokenNumber })}>
              <div className="kds-ticket-head">
                <div>
                  <div className="kds-token">{order.tokenNumber}</div>
                  <div className={`kds-table${order.orderType === 'Takeaway' ? ' kds-takeaway' : ''}`}>{where}</div>
                </div>
                <div className="kds-tags">
                  <span className="kds-stage">{t(`kitchen.${stage}`, { minutes })}</span>
                  {cooking && <span className="kds-cooking">{t('kitchen.cooking')}</span>}
                </div>
              </div>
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
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export default KitchenDisplay;
