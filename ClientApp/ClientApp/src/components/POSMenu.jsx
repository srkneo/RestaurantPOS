import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import WeightDialog, { measureText } from './WeightDialog';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import DialogHeader from '../ui/DialogHeader';
import BillDialog from './BillDialog';
import MoveItemsDialog from './MoveItemsDialog';
import ItemOptionsDialog from './ItemOptionsDialog';
import { bogoCartOffers } from './buyOneGetOne';
import StateMessage from '../ui/StateMessage';
import Icon from '../ui/Icon';
import { formatMoney, minutesSince, newClientId } from '../ui/format';
import './POSMenu.css';
import './posKeys.css';
import ShortcutHelpDialog from './ShortcutHelpDialog';
import HeldOrdersDialog from './HeldOrdersDialog';
import OpenItemDialog from './OpenItemDialog';
import { canAddOpenItem, needsOpenPin, openMax, openCartLine, openOrderLine, hasOpenLines } from './openItemsPos';
import { MAX_HELD, heldKey, readHeld, holdOrder, removeHeld, resumeLines } from './heldOrders';
import { posKeyAction, nextTileIndex, nextLineIndex, posShortcutList, hintsOn, setHintsOn, isTyping } from './posKeys';
import { useAuth } from '../AuthContext';
import { useCapabilities } from '../CapabilityContext';
import { saveOffline, isUnreachable } from '../offline/orderQueue';
import { readMenuCache, writeMenuCache } from '../offline/menuCache';
import { printDocument } from '../print/directPrint';
import { autoPrintAllowed } from '../print/autoPrint';
import { getPrinter } from '../print/printerSetting';
import PrinterSetupBanner from '../print/PrinterSetupBanner';
import PrinterStatusChip from '../print/PrinterStatusChip';
import { deliveryMobile, deliveryReady } from './deliveryRules';
import { itemsOfMenu, pickMenu, readMenuChoice, saveMenuChoice } from './posMenus';
import GuestsField, { guestsProblem } from './GuestsField';
import CustomerCard from './CustomerCard';
import { mergeReorder } from './reorderCart';
import AdvanceOrderButton from './AdvanceOrderButton';
import AdvanceTodayChip from './AdvanceTodayChip';

const MAX_QTY = 99;

// One order line per item, size and set of extras.
const idList = (ids) => [...(ids ?? [])].sort((a, b) => a - b).join(',');
// ADD1b: the add-on group choices (choiceIds) are part of the line too.
const lineKey = (id, variantId, addOnIds, choiceIds) => `${id}|${variantId ?? ''}|${idList(addOnIds)}|${idList(choiceIds)}`;
const hasOptions = (item) => (item.variants?.length ?? 0) > 0 || (item.addOns?.length ?? 0) > 0 || (item.groups?.length ?? 0) > 0;
const ALL = '__all__';
const FAVOURITES = '__favourites__';

export function VegMark({ isVeg }) {
  const t = useT();
  const label = isVeg === false ? t('pos.nonVeg') : t('pos.veg');
  return <span className={`pos-veg ${isVeg === false ? 'nonveg' : 'veg'}`} role="img" aria-label={label} title={label} />;
}

const POSMenu = () => {
  const [weighing, setWeighing] = useState(null);
  const t = useT();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editId = searchParams.get('edit');

  const [menuItems, setMenuItems] = useState([]);
  // MENU2b: menus of the outlet (Lunch, Bar) and the one chosen on this device.
  const [menuCards, setMenuCards] = useState({ menus: [], defaultMenuId: null });
  const [menuChoice, setMenuChoice] = useState(readMenuChoice);
  const [tables, setTables] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [offlineSince, setOfflineSince] = useState(null); // set when the menu comes from this till's saved copy
  const auth = useAuth();
  const { has, loading: capsLoading } = useCapabilities();
  const tablesOn = !capsLoading && has('tables');
  // Captain mode: a waiter (and no till role) takes orders but does not bill.
  const userRoles = auth?.user?.roles ?? [];
  const isWaiter = userRoles.includes('waiter') && !['cashier', 'manager', 'admin'].some((r) => userRoles.includes(r));
  const cacheKey = `pos-menu:${auth?.user?.email ?? 'anon'}`;
  const [cart, setCart] = useState([]);
  const [category, setCategory] = useState(ALL);
  const [search, setSearch] = useState('');
  const [codeText, setCodeText] = useState(''); // SC1: Short code box
  const [codeError, setCodeError] = useState('');
  const [orderType, setOrderType] = useState('DineIn');
  const [selectedTable, setSelectedTable] = useState('');
  const [tableGrid, setTableGrid] = useState(false);
  // Table id -> the next booking for it (from 30 minutes ago to the next two hours).
  const [reserved, setReserved] = useState({});
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(''); // DLV1b
  const [guests, setGuests] = useState(''); // GUEST1b: number of guests of a new dine-in order
  // HOLD1: orders put aside on this till (device storage per business and outlet).
  const [heldOpen, setHeldOpen] = useState(false);
  // OPEN1b: null, 'add' or 'pin'. Keep null (not false) so === 'pin' is valid across all types.
  const [openItemOpen, setOpenItemOpen] = useState(null);
  const openPin = useRef('');
  const [heldList, setHeldList] = useState([]);
  const [noteOpen, setNoteOpen] = useState(null);
  // The item whose size and extras are being chosen.
  const [choosing, setChoosing] = useState(null);
  const [placing, setPlacing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [editing, setEditing] = useState(null); // { id, tokenNumber, version }
  const [lastPlaced, setLastPlaced] = useState(null); // { id, tokenNumber } of the order just placed
  const [billOrderId, setBillOrderId] = useState(null);
  const [moveOrderId, setMoveOrderId] = useState(null);
  // KEY1a: the order line picked with Ctrl+Up / Ctrl+Down, the F1 help window, key hints, the table number typed after F6.
  const [selectedLine, setSelectedLine] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [hints, setHints] = useState(() => hintsOn());
  const [tableNo, setTableNo] = useState('');
  const tilesRef = useRef(null);
  const [orderSettings, setOrderSettings] = useState(null);
  const clientOrderId = useRef(newClientId());
  const tRef = useRef(t);
  // The cashier's own choice wins over the outlet default that arrives with the settings.
  const typeChosen = useRef(false);

  // Table status (free, occupied, billed) changes as orders come and go; only the tables are loaded again for it.
  const refreshTables = useCallback(async () => {
    if (!tablesOn) return;
    try {
      const res = await fetch('/api/tables');
      if (res.ok) setTables(await res.json());
    } catch {
      // Keeps the last list; the next change tries again.
    }
  }, [tablesOn]);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // Bookings coming up show on their table tiles; loaded each time the table grid opens. Esc closes it.
  useEffect(() => {
    if (!tableGrid) return undefined;
    let alive = true;
    const onKey = (e) => { if (e.key === 'Escape') setTableGrid(false); };
    window.addEventListener('keydown', onKey);
    fetch('/api/reservations/upcoming')
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (!alive || !Array.isArray(list)) return;
        const map = {};
        list.forEach((r) => { if (r.tableId && !map[r.tableId]) map[r.tableId] = r; });
        setReserved(map);
      })
      .catch(() => {});
    return () => { alive = false; window.removeEventListener('keydown', onKey); };
  }, [tableGrid]);

  // Customer left: a paid table is free again.
  const clearTable = async (tb) => {
    const res = await fetch(`/api/tables/${tb.id}/clear`, { method: 'POST' }).catch(() => null);
    if (res?.ok) {
      showToast(t('pos.tableCleared', { number: tb.tableNumber }));
      refreshTables();
      return;
    }
    let message = null;
    try { message = (await res.json())?.message; } catch { message = null; }
    showToast(message || t('common.error'), 'error');
  };

  // silent: try again in the background without replacing the screen by "Loading".
  const load = useCallback(async (silent) => {
    if (silent !== true) setLoadState('loading');
    // Outlet settings decide which order types the POS offers and which one it starts with.
    const applySettings = (settings) => {
      setOrderSettings(settings);
      if (!editId && !typeChosen.current && settings.defaultOrderType) setOrderType(settings.defaultOrderType);
    };
    try {
      // Skip /api/tables when the outlet does not have the tables capability so table-less counters avoid a 403.
      const tablesFetch = tablesOn ? fetch('/api/tables') : Promise.resolve({ ok: false, status: 403 });
      const [menuRes, tablesRes, settingsRes] = await Promise.all([fetch('/api/menuitems'), tablesFetch, fetch('/api/store/settings')]);
      // C7d: a business without tables gets 403 on /api/tables; the POS then works without tables (takeaway, counter).
      const noTables = tablesRes.status === 403;
      if (!menuRes.ok || (!tablesRes.ok && !noTables)) throw new Error('load failed');
      const menu = await menuRes.json();
      const tableList = noTables ? [] : await tablesRes.json();
      const settings = settingsRes?.ok ? await settingsRes.json() : null;
      setMenuItems(menu);
      setTables(tableList);
      if (settings) applySettings(settings);
      setOfflineSince(null);
      writeMenuCache(cacheKey, { menu, tables: tableList, settings });
      setLoadState('ready');
    } catch {
      // No server: work from the menu saved the last time this till was online.
      const cached = readMenuCache(cacheKey);
      if (cached?.menu && cached?.tables) {
        setMenuItems(cached.menu);
        setTables(cached.tables);
        if (cached.settings) applySettings(cached.settings);
        setOfflineSince(cached.savedAt);
        setLoadState('ready');
      } else {
        setLoadState('error');
      }
    }
  }, [editId, cacheKey, tablesOn]);

  useEffect(() => {
    if (capsLoading) return;
    load();
  }, [load, capsLoading]);

  // While working from the saved menu, quietly try the server again: when the browser is back online and every 30 seconds.
  useEffect(() => {
    if (!offlineSince) return undefined;
    const retry = () => load(true);
    window.addEventListener('online', retry);
    const timer = setInterval(retry, 30000);
    return () => {
      window.removeEventListener('online', retry);
      clearInterval(timer);
    };
  }, [offlineSince, load]);

  const resetOrder = useCallback(() => {
    setCart([]);
    openPin.current = '';
    setSelectedTable('');
    setCustomerName('');
    setCustomerPhone('');
    setDeliveryAddress('');
    setGuests('');
    setNoteOpen(null);
    clientOrderId.current = newClientId();
  }, []);

  // /pos?edit=12 loads order 12 so its items can be changed before cooking starts.
  useEffect(() => {
    if (!editId) {
      setEditing(null);
      return;
    }
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/orders/${editId}`);
        if (!res.ok) throw new Error('not found');
        const order = await res.json();
        if (!active) return;
        if (order.status !== 'Received') {
          showToast(tRef.current('pos.cannotEdit'), 'error');
          navigate('/orders');
          return;
        }
        setEditing({ id: order.id, tokenNumber: order.tokenNumber, version: order.version });
        setOrderType(order.orderType || 'DineIn');
        setSelectedTable(order.tableId ? String(order.tableId) : '');
        setCustomerName(order.customerName || '');
        setCustomerPhone(order.customerPhone || '');
        setDeliveryAddress(order.deliveryAddress || '');
        setCart(order.items.map((i) => ({
          key: lineKey(i.menuItemId, i.variantId, i.addOnIds, i.choiceIds), id: i.menuItemId, name: i.itemName, price: Number(i.unitPrice),
          quantity: i.quantity, note: i.note || '', variantId: i.variantId ?? null, addOnIds: i.addOnIds ?? [], choiceIds: i.choiceIds ?? [],
          options: i.options ?? null, measure: i.measure ?? null,
          ...(i.isOpenItem ? { open: true, key: `open-${i.id}` } : {}),
        })));
      } catch {
        if (active) showToast(tRef.current('common.error'), 'error');
      }
    })();
    return () => {
      active = false;
    };
  }, [editId, navigate, showToast]);

  // Tell the cashier when the kitchen marks an order ready.
  useEffect(() => {
    const connection = new signalR.HubConnectionBuilder().withUrl('/orderHub').withAutomaticReconnect().build();
    connection.on('OrderStatusChanged', (data) => {
      if (data.status === 'Ready') showToast(tRef.current('pos.orderReady', { token: data.tokenNumber }));
      refreshTables();
    });
    connection.on('ReceiveNewOrder', () => refreshTables());
    connection.on('OrderUpdated', () => refreshTables());
    // A guest at a table pressed Call waiter or Ask for bill on the QR page.
    connection.on('TableCall', (call) => {
      showToast(tRef.current(call.kind === 'bill' ? 'qr.tableWantsBill' : 'qr.tableCalls', { number: call.tableNumber }));
    });
    // A guest gave 1 or 2 stars from the feedback QR on the bill.
    connection.on('LowRating', (r) => {
      showToast(tRef.current('feedback.lowRating', { rating: r.rating, label: r.orderLabel ?? '', number: r.invoiceNumber }));
    });
    const started = connection.start().catch((err) => console.error(err));
    return () => {
      started.then(() => connection.stop());
    };
  }, [showToast, refreshTables]);

  // Adds one of a line (item, size and extras). The same item with another size or other extras is its own line.
  const addLine = (line) => {
    const key = lineKey(line.id, line.variantId, line.addOnIds, line.choiceIds);
    setCart((prev) => {
      const found = prev.find((l) => l.key === key);
      if (!found) return [...prev, { variantId: null, addOnIds: [], choiceIds: [], options: null, ...line, key, quantity: 1, note: '' }];
      if (found.quantity >= MAX_QTY) return prev;
      return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
    });
  };

  // CUST1b: a loyalty guest's earlier order goes into the cart at today's prices (CustomerCard leaves out what cannot be sold now).
  const addReorder = (reorderLines) => setCart((prev) => mergeReorder(prev, reorderLines, lineKey));

  const addWeighed = (item, measure) => {
    const line = { id: item.id, name: `${item.name} (${measureText(measure, item.sellUnit)})`, price: Math.round(Number(item.price) * measure * 100) / 100, measure, variantId: null, addOnIds: [], options: null, key: `${item.id}-w-${Date.now()}-${Math.random()}`, quantity: 1, note: '' };
    setCart((prev) => [...prev, line]);
  };

  // Tapping an item: straight into the order, or first the size and extras when it has any.
  const tapItem = (item) => {
    if (item.sellUnit === 'kg' || item.sellUnit === 'litre') { setWeighing(item); return; }
    if (hasOptions(item)) {
      setChoosing(item);
      return;
    }
    addLine({ id: item.id, name: item.name, price: Number(item.price) });
  };

  // SC1: Short code box. CODE or 3*CODE + Enter adds the dish exactly as a tap on its tile does.
  const addByCode = () => {
    const text = codeText.trim().toUpperCase();
    if (!text) return;
    const match = /^(?:(\d{1,3})\*)?([A-Z0-9]{1,10})$/.exec(text);
    if (!match) { setCodeError(t('pos.shortCode.unknown', { code: text })); return; }
    const qty = match[1] ? Number(match[1]) : 1;
    if (qty < 1 || qty > MAX_QTY) { setCodeError(t('pos.shortCode.badQty')); return; }
    const item = menuItems.find((i) => (i.shortCode ?? '').toUpperCase() === match[2]);
    if (!item) { setCodeError(t('pos.shortCode.unknown', { code: match[2] })); return; }
    setCodeError('');
    setCodeText('');
    const opensDialog = item.sellUnit === 'kg' || item.sellUnit === 'litre' || hasOptions(item);
    const times = opensDialog ? 1 : qty;
    for (let n = 0; n < times; n += 1) tapItem(item);
  };

  const changeQty = (line, delta) => {
    setCart((prev) => {
      const quantity = line.quantity + delta;
      if (quantity <= 0) return prev.filter((l) => l.key !== line.key);
      if (quantity > MAX_QTY) return prev;
      return prev.map((l) => (l.key === line.key ? { ...l, quantity } : l));
    });
  };

  const setNote = (key, note) => setCart((prev) => prev.map((l) => (l.key === key ? { ...l, note } : l)));

  // QTY1 (Mahesh, 13 Dec 2026): tap the number on a line to type the quantity. Enter or leaving the box saves it,
  // Escape keeps the old one. Empty, 0 or not a whole number keeps the old quantity; above the limit becomes the limit.
  const [qtyEdit, setQtyEdit] = useState(null);
  const saveQty = () => {
    if (!qtyEdit) return;
    const { key, text: typed } = qtyEdit;
    setQtyEdit(null);
    const n = Number(String(typed).trim());
    if (!Number.isInteger(n) || n < 1) return;
    if (n > MAX_QTY) showToast(t('pos.qtyLimit', { max: MAX_QTY }), 'error');
    const quantity = Math.min(n, MAX_QTY);
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, quantity } : l)));
  };

  const lines = () => cart.map((l) => (l.open ? openOrderLine(l) : {
    menuItemId: l.id, quantity: l.quantity, note: l.note?.trim() || null,
    ...(l.variantId ? { variantId: l.variantId } : {}),
    ...(l.addOnIds?.length ? { addOnIds: l.addOnIds } : {}),
    ...(l.choiceIds?.length ? { choiceIds: l.choiceIds } : {}),
    ...(l.measure ? { measure: l.measure } : {}),
  }));
  const withPin = (body) => (openPin.current && hasOpenLines(cart) ? { ...body, approverPin: openPin.current } : body);

  const tableInfo = orderType === 'DineIn' ? tables.find((tb) => String(tb.id) === selectedTable) : null;
  // Simple counter (bakery): no table, no customer name, and the bill opens as soon as the order is placed.
  const simple = orderSettings?.simpleCounter === true;
  // Running tab: the table already has an open order, so these items become its next round.
  // A printed but unpaid bill (Billed) is a running tab too: new items join the same token and the bill is worked out again.
  const tab = !editing && (tableInfo?.status === 'Occupied' || tableInfo?.status === 'Billed') && tableInfo.orderId ? tableInfo : null;

  // HOLD1: only an order that is not on the server yet can be held (not an edit, not a round on a running table).
  const heldStore = heldKey(auth?.user);
  useEffect(() => { setHeldList(readHeld(heldStore)); }, [heldStore]);
  const canHold = !editing && !tab;
  const canAddOpen = !isWaiter && canAddOpenItem(userRoles);
  const addOpenItem = (item, pin) => {
    if (pin) openPin.current = pin;
    setCart((prev) => [...prev, openCartLine(item)]);
    setOpenItemOpen(null);
  };
  const holdCurrent = (quiet = false) => {
    if (!canHold || cart.length === 0) return null;
    const result = holdOrder(heldStore, { cart, orderType, table: selectedTable, customerName, customerPhone, deliveryAddress }, menuItems);
    if (!result.ok) {
      showToast(t(result.error === 'full' ? 'hold.full' : 'hold.failed', { max: MAX_HELD }), 'error');
      return null;
    }
    setHeldList(result.list);
    resetOrder();
    if (!quiet) showToast(t('hold.done'));
    return result.list;
  };
  const resumeHeld = (held) => {
    if (!canHold) return;
    // Lines already on the POS are held first, so nothing is lost.
    if (cart.length > 0 && holdCurrent(true) == null) return;
    const { lines, dropped } = resumeLines(held, menuItems);
    setHeldList(removeHeld(heldStore, held.id));
    resetOrder();
    typeChosen.current = true;
    setOrderType(held.orderType || 'DineIn');
    setSelectedTable(held.table ?? '');
    setCustomerName(held.customerName ?? '');
    setCustomerPhone(held.customerPhone ?? '');
    setDeliveryAddress(held.deliveryAddress ?? '');
    setCart(lines);
    setHeldOpen(false);
    if (dropped.length > 0) showToast(t('hold.dropped', { items: dropped.join(', ') }), 'error');
    else showToast(t('hold.resumed'));
  };

  // BILL2: withKot false = Bill only (Shift+F9): the order still goes to the kitchen screen, but no KOT prints.
  const addRound = async (open, andBill = false, withKot = true) => {
    try {
      const res = await fetch(`/api/orders/${open.orderId}/add-items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(withPin({ items: lines(), version: open.orderVersion })),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        showToast(data.code === 'billed' ? t('pos.tabBilled', { number: open.tableNumber }) : t('pos.conflict'), 'error');
        refreshTables();
        return;
      }
      if (!res.ok) {
        if (res.status === 403) openPin.current = '';
        showToast(data.message || t('pos.orderFailed'), 'error');
        return;
      }
      const round = Math.max(1, ...(data.items ?? []).map((i) => i.round ?? 1));
      showToast(t(open.status === 'Billed' ? 'pos.roundAddedBill' : 'pos.roundAdded', { token: open.tokenNumber }));
      setLastPlaced({ id: open.orderId, tokenNumber: open.tokenNumber, round });
      // PRN5b: the new round's KOT prints by itself when this device has auto-print KOT on.
      const kotPrinted = withKot && autoPrintAllowed('kot', userRoles);
      const slip = kotPrinted ? printDocument({ kind: 'kot', id: open.orderId, round: round > 1 ? round : null, showToast, t }) : null;
      // BUGFIX5: a KOT that did not print by itself (print window) prints first in the bill's print window.
      if (andBill) await billAndPrint(open.orderId, kotPrinted || !withKot ? null : { id: open.orderId, round: round > 1 ? round : null }, slip);
      resetOrder();
      refreshTables();
    } catch {
      showToast(t('pos.networkError'), 'error');
    }
  };

  // KOTP1: KOT & bill makes the bill with no discount (the same as Make bill with no changes) and prints it at once
  // (direct printer, else the print window). The bill stays unpaid; a failed bill keeps the placed order and says why.
  const directPrinter = (() => {
    const p = getPrinter();
    return Boolean(p?.route) && p.route !== 'browser';
  })();
  const placingRef = useRef(false);
  // PRNWAIT1 (owner, 28 Dec 2026): the sale never waits for the printer. The bill is made at once; its print follows after the kitchen slip.
  const billAndPrint = async (orderId, kot = null, slip = null) => {
    try {
      let res = await fetch(`/api/orders/${orderId}/bill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      let data = await res.json().catch(() => ({}));
      if (res.status === 409 && data?.code === 'already-billed') {
        // A running tab with a printed bill: the server worked that bill out again, so print it.
        res = await fetch(`/api/orders/${orderId}/bill`);
        data = await res.json().catch(() => ({}));
      }
      if (!res.ok || data?.id == null) {
        showToast(data?.message || t('pos.billFailed'), 'error');
        return;
      }
      showToast(t('pos.billMade'));
      const print = () => printDocument({ kind: 'bill', id: data.id, kot: kot?.id ?? null, kotRound: kot?.round ?? null, showToast, t });
      if (slip) void Promise.resolve(slip).catch(() => {}).then(print);
      else void print();
    } catch {
      showToast(t('pos.billFailed'), 'error');
    }
  };

  // DLV1b: a known mobile fills its last delivery address (and the name when it is empty); nothing is overwritten.
  const fillLastAddress = async () => {
    const mobile = orderType === 'Delivery' && !editing && !deliveryAddress.trim() ? deliveryMobile(customerPhone) : null;
    if (!mobile) return;
    const res = await fetch(`/api/orders/last-address?phone=${mobile}`).catch(() => null);
    if (!res || res.status !== 200) return;
    const found = await res.json().catch(() => null);
    if (!found?.deliveryAddress) return;
    setDeliveryAddress((now) => (now.trim() ? now : found.deliveryAddress));
    if (found.customerName) setCustomerName((now) => (now.trim() ? now : found.customerName));
    showToast(t('pos.addressFilled'));
  };

  const placeOrder = async (andBill = false, withKot = true) => {
    if (placingRef.current) return; // KOTP1: a double tap places one order and makes one bill
    // A table with a printed, unpaid bill takes more items on the same token (see tab above).
    if (!editing && orderType === 'DineIn' && !selectedTable && !simple) {
      showToast(t('pos.needTable'), 'error');
      return;
    }
    if (!editing && orderType === 'Delivery' && !deliveryReady({ customerName, customerPhone, deliveryAddress })) {
      showToast(t('pos.needDeliveryDetails'), 'error');
      return;
    }
    if (!editing && orderType === 'Takeaway' && orderSettings?.takeawayNeedsName !== false && !simple && !customerName.trim()) {
      showToast(t('pos.needName'), 'error');
      return;
    }
    // GUEST1b: the owner's Settings → Ask number of guests (off, optional or required), only for a new dine-in order.
    const askGuests = !editing && !tab && orderType === 'DineIn' && !simple ? (orderSettings?.askGuests ?? 'off') : 'off';
    const guestsError = askGuests === 'off' ? null : guestsProblem(askGuests, guests);
    if (guestsError) {
      showToast(t(guestsError), 'error');
      return;
    }
    if (cart.length === 0) {
      showToast(t('pos.needItems'), 'error');
      return;
    }
    // OPEN1b: an open item that came back from Held, or after a wrong PIN, asks a cashier for the PIN again.
    if (hasOpenLines(cart) && needsOpenPin(userRoles) && !openPin.current) {
      setOpenItemOpen('pin');
      return;
    }
    const newOrder = editing ? null : {
      orderType,
      table: orderType === 'DineIn' && selectedTable ? Number(selectedTable) : null,
      customerName: customerName.trim() || null,
      customerPhone: customerPhone.trim() || null,
      ...(orderType === 'Delivery' ? { deliveryAddress: deliveryAddress.trim() } : {}),
      ...(askGuests !== 'off' && guests.trim() ? { guests: Number(guests) } : {}),
      items: lines(),
      clientOrderId: clientOrderId.current,
    };
    // No server: keep the new order on this till; it is sent by itself when the connection is back (same clientOrderId, so never twice).
    const keepOffline = async () => {
      // OPEN1b: only the server can check a cashier's manager PIN, so such an order is never kept offline.
      if (hasOpenLines(cart) && needsOpenPin(userRoles)) {
        showToast(t('openItem.needsConnection'), 'error');
        return;
      }
      await saveOffline(newOrder);
      showToast(andBill ? t('pos.savedOfflineNoBill') : t('pos.savedOffline'));
      resetOrder();
    };
    placingRef.current = true;
    setPlacing(true);
    if (tab) {
      await addRound(tab, andBill, withKot);
      placingRef.current = false;
      setPlacing(false);
      return;
    }
    try {
      const res = editing
        ? await fetch(`/api/orders/${editing.id}/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(withPin({ items: lines(), version: editing.version })),
        })
        : await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(withPin(newOrder)),
        });
      if (!editing && isUnreachable(res.status)) {
        await keepOffline();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        showToast(data.code === 'cooking-started' ? t('pos.cannotEdit') : t('pos.conflict'), 'error');
        return;
      }
      if (!res.ok) {
        if (res.status === 403) openPin.current = '';
        showToast(data.message || t('pos.orderFailed'), 'error');
        return;
      }
      if (editing) {
        showToast(t('pos.orderUpdated', { token: editing.tokenNumber }));
        resetOrder();
        navigate('/orders');
      } else {
        showToast(t('pos.orderPlaced', { token: data.tokenNumber }));
        setLastPlaced({ id: data.orderId, tokenNumber: data.tokenNumber });
        // PRN5b: the KOT prints by itself when this device has auto-print KOT on.
        const kotPrinted = withKot && autoPrintAllowed('kot', userRoles);
        const slip = kotPrinted ? printDocument({ kind: 'kot', id: data.orderId, showToast, t }) : null;
        refreshTables();
        resetOrder();
        // BUGFIX5: a KOT that did not print by itself (print window) prints first in the bill's print window.
        if (andBill) await billAndPrint(data.orderId, kotPrinted || !withKot ? null : { id: data.orderId }, slip);
        else if ((simple || orderSettings?.payFirst === true) && !isWaiter) setBillOrderId(data.orderId);
      }
    } catch {
      if (!editing) {
        await keepOffline();
        return;
      }
      showToast(t('pos.networkError'), 'error');
    } finally {
      placingRef.current = false;
      setPlacing(false);
    }
  };

  const stopEditing = () => {
    resetOrder();
    navigate('/pos');
  };

  // MENU2b: the menu drop-down shows with two or more menus turned on; a failed load just means no drop-down.
  useEffect(() => {
    let live = true;
    fetch('/api/menus')
      .then((r) => (r?.ok ? r.json() : null))
      .then((d) => { if (live && Array.isArray(d?.menus)) setMenuCards(d); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  const chosenMenu = pickMenu(menuCards.menus, menuChoice, menuCards.defaultMenuId);
  const shownItems = useMemo(() => itemsOfMenu(menuItems, menuCards.menus, chosenMenu), [menuItems, menuCards, chosenMenu]);
  const chooseMenu = (value) => {
    const id = Number(value);
    setMenuChoice(id);
    saveMenuChoice(id);
    setCategory(ALL);
  };

  const hasFavorites = useMemo(() => shownItems.some((i) => i.isFavorite), [shownItems]);
  const hasCodes = useMemo(() => menuItems.some((i) => i.shortCode), [menuItems]);
  const activeCategory = category === FAVOURITES && !hasFavorites ? ALL : category;
  const categories = useMemo(
    () => [ALL, ...(hasFavorites ? [FAVOURITES] : []), ...new Set(shownItems.map((i) => i.category).filter(Boolean))],
    [shownItems, hasFavorites],
  );
  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = shownItems.filter((i) => (activeCategory === ALL || (activeCategory === FAVOURITES ? i.isFavorite : i.category === activeCategory))
      && (!q || i.name.toLowerCase().includes(q) || (i.shortCode ?? '').toLowerCase() === q));
    // SC1: a dish whose short code is exactly the search text comes first, then favourites.
    const exactCode = (i) => (q !== '' && (i.shortCode ?? '').toLowerCase() === q ? 1 : 0);
    return [...list].sort((a, b) => exactCode(b) - exactCode(a) || Number(!!b.isFavorite) - Number(!!a.isFavorite));
  }, [shownItems, activeCategory, search]);
  const anyPhoto = (orderSettings?.showPosPhotos ?? true) && visibleItems.some((i) => i.photoVersion != null);

  const qtyOf = (id) => cart.filter((l) => l.id === id).reduce((sum, l) => sum + l.quantity, 0);
  const itemCount = cart.reduce((sum, l) => sum + l.quantity, 0);
  const orderPanel = useRef(null);
  const bogoOffers = useMemo(() => bogoCartOffers(cart, menuItems), [cart, menuItems]);
  const grossTotal = cart.reduce((sum, l) => sum + l.price * l.quantity, 0);
  const total = Math.max(0, Math.round((grossTotal - bogoOffers.totalDiscount) * 100) / 100);
  const tableNumber = tables.find((tb) => String(tb.id) === selectedTable)?.tableNumber;
  const orderLabel = orderType === 'Delivery'
    ? (customerName.trim() ? t('pos.deliveryName', { name: customerName.trim() }) : t('pos.delivery'))
    : orderType === 'Takeaway'
    ? (customerName.trim() ? t('pos.takeawayName', { name: customerName.trim() }) : t('pos.takeaway'))
    : (tableNumber ? t('pos.tableName', { number: tableNumber }) : '');

  // KEY1a (Mahesh, 11 Dec): keyboard shortcuts, spec tasks/specs/KEY1-keyboard-shortcuts.md. Each key does exactly what
  // its button does (same checks, same roles); nothing happens while a window is open, and letters, +, - and Delete are
  // typing while the cursor is in a text box (posKeys.js).
  // DLV1b: Delivery shows only when the owner turned it on (deliveryEnabled from /api/store/settings).
  const orderTypes = ['DineIn', 'Takeaway', 'Delivery']
    .filter((type) => (type === 'Delivery' ? orderSettings?.deliveryEnabled === true
      : !orderSettings || (type === 'DineIn' ? orderSettings.dineInEnabled : orderSettings.takeawayEnabled)));
  const canPickTable = !simple && !editing && orderType === 'DineIn' && tables.length > 0;
  const canSwitchType = !editing && orderTypes.length > 1;

  // TBL1 (Mahesh, 13 Dec 2026): the table view opens /pos?table=<id> (dine-in with that table chosen) and /pos?type=Takeaway
  // (Pick up). Used once per link, after the tables and settings are in, so the business's first order type does not undo it.
  // A table that is not in the list (deleted or not in use) chooses nothing and says so.
  const tableLink = editId ? null : searchParams.get('table');
  const typeLink = editId ? null : searchParams.get('type');
  const linkUsed = useRef('');
  useEffect(() => {
    if (loadState !== 'ready' || (!tableLink && !typeLink)) return;
    const link = `${tableLink ?? ''}|${typeLink ?? ''}`;
    if (linkUsed.current === link) return;
    linkUsed.current = link;
    if (tableLink) {
      const found = tables.find((tb) => String(tb.id) === tableLink);
      if (!found || !orderTypes.includes('DineIn')) {
        showToast(t('tableView.unknownTable'), 'error');
        return;
      }
      typeChosen.current = true;
      setOrderType('DineIn');
      setSelectedTable(String(found.id));
    } else if ((typeLink === 'Takeaway' || typeLink === 'Delivery') && orderTypes.includes(typeLink)) {
      typeChosen.current = true;
      setOrderType(typeLink);
    }
  }, [loadState, tableLink, typeLink, tables, orderTypes, showToast, t]);
  const billFor = tab?.orderId ?? lastPlaced?.id ?? null;
  const shortcutKeys = posShortcutList({ hasCodes, canTable: canPickTable, canType: canSwitchType, canBill: !isWaiter });
  const focusBox = (id) => {
    const box = document.getElementById(id);
    if (!box) return false;
    box.focus();
    // The next search replaces the old one.
    if (id === 'pos-search') box.select();
    return true;
  };
  const backToBox = () => focusBox(hasCodes && search.trim() === '' ? 'pos-code' : 'pos-search');
  const tileButtons = () => Array.from(tilesRef.current?.querySelectorAll('.pos-item') ?? []);
  const gridColumns = () => {
    if (!tilesRef.current) return 1;
    const cols = window.getComputedStyle(tilesRef.current).gridTemplateColumns || '';
    return cols.split(' ').filter((c) => c && c !== 'none').length || 1;
  };
  const moveLine = (step) => {
    if (cart.length === 0) return false;
    const next = nextLineIndex(cart.findIndex((l) => l.key === selectedLine), step, cart.length);
    setSelectedLine(cart[next].key);
    // Out of the text box, so + - Delete N act on the picked line.
    if (isTyping(document.activeElement)) document.activeElement.blur();
    return true;
  };
  const withLine = (run) => {
    const line = cart.find((l) => l.key === selectedLine);
    if (!line) return false;
    run(line);
    return true;
  };
  const keyHandlers = {
    code: () => hasCodes && focusBox('pos-code'),
    search: () => focusBox('pos-search'),
    tiles: () => {
      const first = tileButtons().find((tile) => !tile.disabled);
      if (!first) return false;
      first.focus();
      return true;
    },
    tileExit: backToBox,
    found: () => search.trim() !== '' && focusBox('pos-search'),
    type: () => {
      if (!canSwitchType) return false;
      typeChosen.current = true;
      // DLV1b: F4 goes to the next order type that is turned on (dine-in, takeaway, delivery).
      setOrderType(orderTypes[(orderTypes.indexOf(orderType) + 1) % orderTypes.length]);
      return true;
    },
    table: () => {
      if (!canPickTable) return false;
      setTableNo('');
      setTableGrid('keys');
      return true;
    },
    linePrev: () => moveLine(-1),
    lineNext: () => moveLine(1),
    qtyUp: () => withLine((line) => changeQty(line, 1)),
    qtyDown: () => withLine((line) => changeQty(line, -1)),
    lineRemove: () => withLine((line) => {
      setCart((prev) => prev.filter((l) => l.key !== line.key));
      setSelectedLine(null);
    }),
    lineNote: () => withLine((line) => {
      setNoteOpen(line.key);
      setTimeout(() => document.querySelector('.pos-line-selected .pos-note')?.focus(), 0);
    }),
    place: () => {
      if (placing) return false;
      placeOrder(false);
      return true;
    },
    placeBill: () => {
      if (isWaiter || editing || placing) return false;
      placeOrder(true);
      return true;
    },
    billOnly: () => {
      if (isWaiter || editing || placing) return false;
      placeOrder(true, false);
      return true;
    },
    bill: () => {
      if (isWaiter || billFor == null) return false;
      setBillOrderId(billFor);
      return true;
    },
    hold: () => holdCurrent() != null,
    help: () => {
      setHelpOpen(true);
      return true;
    },
  };
  const runKey = (action, target) => {
    if (action.startsWith('category:')) {
      const chip = categories[Number(action.slice('category:'.length))];
      if (chip === undefined) return false;
      setCategory(chip);
      return true;
    }
    if (action.startsWith('tile:')) {
      const tiles = tileButtons();
      const next = nextTileIndex(tiles.indexOf(target), action.slice('tile:'.length), tiles.length, gridColumns());
      if (next < 0) return backToBox();
      const tile = tiles[next];
      if (!tile) return false;
      tile.focus();
      return true;
    }
    return keyHandlers[action]?.() === true;
  };
  const keyHandler = useRef(null);
  keyHandler.current = (e) => {
    if (helpOpen) {
      if (e.key === 'Escape' || e.key === 'F1') {
        e.preventDefault();
        setHelpOpen(false);
      }
      return;
    }
    const windowOpen = choosing || weighing || billOrderId != null || confirmClear || tableGrid || heldOpen || openItemOpen || document.querySelector('[aria-modal="true"]');
    if (loadState !== 'ready' || windowOpen) return;
    const action = posKeyAction(e);
    if (action && runKey(action, e.target)) e.preventDefault();
  };
  useEffect(() => {
    const onKey = (e) => keyHandler.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const toggleHints = (on) => {
    setHintsOn(on);
    setHints(on);
  };
  // F6 then the table number + Enter picks that table; an unknown number says so and picks nothing.
  const pickTableByNumber = () => {
    const wanted = tableNo.trim().toLowerCase();
    if (!wanted) return;
    const found = tables.find((tb) => String(tb.tableNumber).toLowerCase() === wanted);
    if (!found) {
      showToast(t('keys.noTable', { number: tableNo.trim() }), 'error');
      return;
    }
    setSelectedTable(String(found.id));
    setTableGrid(false);
  };

  return (
    <div className={`pos-screen${cart.length > 0 ? ' has-cart-bar' : ''}${orderSettings?.touchSize === 'large' ? ' pos-touch-large' : ''}`}>
      <main className="pos-menu">
        <PrinterSetupBanner roles={userRoles} />
        <PrinterStatusChip />
        <AdvanceTodayChip />
        {editing && (
          <div className="pos-editing" role="status">
            <span>{t('pos.editing', { token: editing.tokenNumber })}</span>
            <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={stopEditing}>{t('pos.stopEditing')}</button>
          </div>
        )}
        <div className="pos-type" role="group" aria-label={t('pos.orderType')}>
          {orderTypes.map((type) => (
            <button key={type} type="button" className="pos-chip" aria-pressed={orderType === type} disabled={!!editing}
              onClick={() => { typeChosen.current = true; setOrderType(type); }}>
              {type === 'DineIn' ? t('pos.dineIn') : type === 'Delivery' ? t('pos.delivery') : t('pos.takeaway')}
            </button>
          ))}
          {hints && canSwitchType && <kbd className="pos-key-hint" aria-hidden="true">F4</kbd>}
        </div>
        <div className="pos-filters">
          {simple && orderType !== 'Delivery' ? null : orderType === 'DineIn' ? (
            <div className="pos-field-table">
              <label htmlFor="pos-table" className="form-label">{t('pos.table')}</label>
              {hints && canPickTable && <kbd className="pos-key-hint" aria-hidden="true">F6</kbd>}
              {/* One picker: shows the chosen table and opens the grid with every table's state. */}
              <button id="pos-table" type="button" className="form-select text-start" disabled={!!editing} onClick={() => setTableGrid(true)}>
                {!tableInfo ? t('pos.chooseTable')
                  : tableInfo.status === 'Occupied' ? t('pos.tableBusy', { number: tableInfo.tableNumber, token: tableInfo.tokenNumber })
                    : tableInfo.status === 'Billed' ? t('pos.tableBilled', { number: tableInfo.tableNumber })
                      : t('pos.tableName', { number: tableInfo.tableNumber })}
              </button>
              {tab && tab.status !== 'Billed' && <div className="pos-hint pos-tab-hint" role="status">{t('pos.tabOpen', { number: tab.tableNumber, token: tab.tokenNumber })}</div>}
              {tab && tab.status !== 'Billed' && (
                <button type="button" className="btn btn-outline-secondary btn-sm align-self-start" data-testid="pos-move-items" onClick={() => setMoveOrderId(tab.orderId)}>
                  <Icon name="right-left" className="me-1" />{t('move.button')}
                </button>
              )}
              {tab && tab.status === 'Billed' && (
                <div className="pos-hint pos-tab-hint text-warning-emphasis" role="status">{t('pos.tabBilledAdd', { number: tab.tableNumber, token: tab.tokenNumber })}</div>
              )}
            </div>
          ) : (
            <>
              <div className="pos-field-customer">
                <label htmlFor="pos-customer" className="form-label">{t('pos.customerName')}</label>
                <input id="pos-customer" className="form-control" maxLength={100} autoComplete="off" disabled={!!editing}
                  value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
              </div>
              <div className="pos-field-phone">
                <label htmlFor="pos-phone" className="form-label">{t(orderType === 'Delivery' ? 'pos.deliveryPhone' : 'pos.customerPhone')}</label>
                <input id="pos-phone" type="tel" inputMode="tel" className="form-control" maxLength={20} autoComplete="off" disabled={!!editing}
                  value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} onBlur={fillLastAddress} />
              </div>
              {!editing && <CustomerCard phone={customerPhone} onReorder={addReorder} />}
              {orderType === 'Delivery' && (
                <div className="pos-field-address">
                  <label htmlFor="pos-address" className="form-label">{t('pos.deliveryAddress')}</label>
                  <input id="pos-address" className="form-control" maxLength={300} autoComplete="off" disabled={!!editing}
                    value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} />
                </div>
              )}
            </>
          )}
          {!simple && orderType === 'DineIn' && !editing && !tab && (orderSettings?.askGuests === 'optional' || orderSettings?.askGuests === 'required') && (
            <GuestsField value={guests} onChange={setGuests} required={orderSettings.askGuests === 'required'} />
          )}
          <div className="pos-field-search">
            <label htmlFor="pos-search" className="form-label">{t('pos.search')}</label>
            {hints && <kbd className="pos-key-hint" aria-hidden="true">F3</kbd>}
            <input id="pos-search" type="search" className="form-control" placeholder={t('pos.searchHint')}
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {hasCodes && (
            <div className="pos-field-code">
              <label htmlFor="pos-code" className="form-label">{t('pos.shortCode')}</label>
              {hints && <kbd className="pos-key-hint" aria-hidden="true">F2</kbd>}
              <input id="pos-code" className={`form-control${codeError ? ' is-invalid pos-code-shake' : ''}`} maxLength={14} autoComplete="off" autoCapitalize="characters"
                placeholder={t('pos.shortCode.hint')} value={codeText} aria-describedby={codeError ? 'pos-code-error' : undefined}
                onChange={(e) => { setCodeText(e.target.value); setCodeError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); addByCode(); } }} />
              {codeError && <div id="pos-code-error" className="invalid-feedback d-block" role="alert">{codeError}</div>}
            </div>
          )}
        </div>

        {loadState === 'loading' && <StateMessage kind="loading" />}
        {loadState === 'ready' && offlineSince && (
          <p className="alert alert-warning py-2 mb-2" role="status">
            {t('pos.offlineMenu', { time: new Date(offlineSince).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) })}
          </p>
        )}
        {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
        {loadState === 'ready' && (
          <>
            {chosenMenu != null && (
              <div className="pos-menu-bar" role="group" aria-label={t('pos.menu')}>
                <span className="pos-menu-label"><Icon name="book-open" />{t('pos.menu')}</span>
                <div className="pos-menu-pills">
                  {menuCards.menus.map((m) => (
                    <button key={m.id} type="button" className="pos-menu-pill"
                      aria-pressed={chosenMenu === m.id} onClick={() => chooseMenu(m.id)}>
                      {m.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="pos-chips" role="group" aria-label={t('pos.categories')}>
              {categories.map((c) => (
                <button key={c} type="button" className="pos-chip" aria-pressed={activeCategory === c} onClick={() => setCategory(c)}>
                  {c === ALL ? t('pos.all') : c === FAVOURITES ? `★ ${t('pos.favourites')}` : c}
                </button>
              ))}
            </div>
            {visibleItems.length === 0 ? (
              <StateMessage kind="empty" message={t('pos.noItems')} />
            ) : (
              <div ref={tilesRef} className={`pos-items pos-text-${orderSettings?.menuTextSize ?? 'normal'}`}>
                {visibleItems.map((item) => {
                  const qty = qtyOf(item.id);
                  const showPhoto = (orderSettings?.showPosPhotos ?? true) && item.photoVersion != null;
                  return (
                    <button key={item.id} type="button" className={`pos-item${qty ? ' in-cart' : ''}`}
                      aria-label={t('pos.addItem', { name: item.name })} onClick={() => tapItem(item)}>
                      {showPhoto && (
                        <img className="pos-item-photo" src={`/api/menu/items/${item.id}/photo?v=${item.photoVersion}`} alt="" loading="lazy" />
                      )}
                      {!showPhoto && anyPhoto && (
                        <span className="pos-item-photo pos-item-photo-empty" aria-hidden="true"><Icon name="utensils" /></span>
                      )}
                      <span className="pos-item-cat"><VegMark isVeg={item.isVeg} /><span>{item.category}</span>{item.shortCode && <span className="pos-item-code">{item.shortCode}</span>}{item.isFavorite && <Icon name="star" className="pos-fav-star ms-auto" />}</span>
                      <span className="pos-item-name">{item.name}</span>
                      {(item.includes || item.description) && (
                        <span className="pos-item-desc">{item.includes ? item.includes.split(', ').join(' · ') : item.description}</span>
                      )}
                      <span className="pos-item-foot">
                        {item.variants?.length
                          ? t('pos.fromPrice', { price: formatMoney(Math.min(...item.variants.map((v) => Number(v.price)))) })
                          : formatMoney(item.price)}
                        {/* ICON1a (Mahesh, 19 Dec 2026): a cart icon instead of the words, which stay in the hover tooltip and for screen readers. */}
                        {qty > 0 && (
                          <span className="pos-badge pos-cart-badge" title={t('pos.inCart', { count: qty })} data-testid="pos-in-cart">
                            <Icon name="cart-shopping" />
                            {/* CART2 (24 Dec 2026): how many are in the order, seen on the tile; the new number jumps a little at every tap. */}
                            <span key={qty} className="pos-cart-count" aria-hidden="true" data-testid="pos-cart-count">{qty}</span>
                            <span className="visually-hidden">{t('pos.inCart', { count: qty })}</span>
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <aside className="pos-order" aria-label={t('pos.currentOrder')} ref={orderPanel}>
        <div className="pos-order-head">
          <h2>{t('pos.currentOrder')}</h2>
          {orderLabel && <span className="pos-order-table">{orderLabel}</span>}
        </div>
        <div className="pos-order-lines">
          {cart.length === 0 ? (
            <p className="pos-empty-cart">{t('pos.emptyCart')}</p>
          ) : (
            cart.map((l) => {
              const bogoOffer = bogoOffers.lineOffers.get(l.key);
              const lineAmount = bogoOffer ? Math.max(0, l.price * l.quantity - bogoOffer.amount) : l.price * l.quantity;
              return (
              <div key={l.key} className={`pos-line-wrap${selectedLine === l.key ? ' pos-line-selected' : ''}`} aria-current={selectedLine === l.key ? 'true' : undefined}>
                <div className="pos-line">
                  <div className="pos-line-info">
                    <div className="pos-line-name">{l.name}</div>
                    {l.options && <div className="pos-line-options">{l.options}</div>}
                    <div className="pos-line-price">
                      {formatMoney(lineAmount)}
                      {bogoOffer && (
                        <>
                          {' '}
                          <span className="pos-line-bogo" data-testid="pos-line-bogo">
                            {t('bogo.cartFree', { count: bogoOffer.freeCount, amount: formatMoney(bogoOffer.amount) })}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <button type="button" className="pos-qty-btn" aria-label={t('pos.oneLess', { name: l.name })} onClick={() => changeQty(l, -1)}>−</button>
                  {qtyEdit?.key === l.key ? (
                    <input className="form-control pos-qty-input" type="text" inputMode="numeric" maxLength={3} autoFocus
                      aria-label={t('pos.typeQty', { name: l.name })} value={qtyEdit.text}
                      onChange={(e) => setQtyEdit({ key: l.key, text: e.target.value.replace(/\D/g, '') })}
                      onFocus={(e) => e.target.select()}
                      onBlur={saveQty}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); saveQty(); }
                        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setQtyEdit(null); }
                      }} />
                  ) : (
                    <button type="button" className="pos-qty" aria-label={t('pos.changeQty', { name: l.name, qty: l.quantity })} title={t('pos.changeQty', { name: l.name, qty: l.quantity })}
                      onClick={() => setQtyEdit({ key: l.key, text: String(l.quantity) })}>{l.quantity}</button>
                  )}
                  <button type="button" className="pos-qty-btn" aria-label={t('pos.oneMore', { name: l.name })} onClick={() => changeQty(l, 1)}>+</button>
                </div>
                {noteOpen === l.key || l.note ? (
                  <input className="form-control form-control-sm pos-note" maxLength={200} aria-label={t('pos.addNote', { name: l.name })}
                    placeholder={t('pos.notePlaceholder')} value={l.note} autoFocus={noteOpen === l.key && !l.note}
                    onChange={(e) => setNote(l.key, e.target.value)} />
                ) : (
                  <button type="button" className="pos-note-btn" aria-label={t('pos.addNote', { name: l.name })} onClick={() => setNoteOpen(l.key)}>
                    + {t('pos.note')}
                  </button>
                )}
              </div>
              );
            })
          )}
        </div>
        {bogoOffers.totalDiscount > 0 && (
          <div className="pos-bogo-total" data-testid="pos-bogo-line">
            <span>{t('bogo.line')}</span>
            <span>-{formatMoney(bogoOffers.totalDiscount)}</span>
          </div>
        )}
        <div className="pos-total">
          <span className="fw-semibold">{t(itemCount === 1 ? 'pos.totalOne' : 'pos.total', { count: itemCount })}</span>
          <span className="pos-total-amount">{formatMoney(total)}</span>
        </div>
        {lastPlaced && (
          <div className="pos-last-order" role="status">
            <span className="fw-semibold">{t('bill.lastOrder', { token: lastPlaced.tokenNumber })}</span>
            <div className="d-flex gap-2">
              {!isWaiter && (
                <button type="button" className="btn btn-outline-primary btn-sm px-3" onClick={() => setBillOrderId(lastPlaced.id)}>
                  {t('bill.billAndPay')}
                  {hints && <kbd className="pos-key-hint" aria-hidden="true">F10</kbd>}
                </button>
              )}
              <button type="button" className="btn btn-outline-secondary btn-sm px-3"
                onClick={() => printDocument({ kind: 'kot', id: lastPlaced.id, round: lastPlaced.round > 1 ? lastPlaced.round : null, showToast, t })}>
                {t('bill.printKot')}
              </button>
            </div>
          </div>
        )}
        <button type="button" className="btn btn-primary pos-place" onClick={() => placeOrder(false)} disabled={placing}>
          {placing ? t('pos.placing') : editing ? t('pos.saveChanges') : tab ? t('pos.addToOrder', { token: tab.tokenNumber }) : t('pos.placeOrder')}
          {hints && <kbd className="pos-key-hint" aria-hidden="true">F8</kbd>}
        </button>
        {/* LAYOUT1 (Mahesh, 19 Dec 2026): the action buttons take less height, so more of the order list shows:
            KOT & bill and Bill only side by side, the smaller buttons in rows of three. */}
        {!isWaiter && !editing && (
          <div className="pos-actions-row">
            <button type="button" className="btn btn-outline-primary pos-place-bill" onClick={() => placeOrder(true)} disabled={placing}>
              {directPrinter ? t('pos.kotPrintBill') : t('pos.kotBill')}
              {hints && <kbd className="pos-key-hint" aria-hidden="true">F9</kbd>}
            </button>
            <button type="button" className="btn btn-outline-secondary pos-bill-only" onClick={() => placeOrder(true, false)} disabled={placing}>
              {directPrinter ? t('pos.printBillOnly') : t('pos.billOnly')}
              {hints && <kbd className="pos-key-hint" aria-hidden="true">Shift+F9</kbd>}
            </button>
          </div>
        )}
        <div className="pos-actions-small">
          {/* ADV1b: book this cart for a later date and time */}
          {!isWaiter && !editing && !tab && (
            <AdvanceOrderButton orderType={orderType} customerName={customerName} customerPhone={customerPhone} deliveryAddress={deliveryAddress}
              lines={lines} orderValue={total} hasOpen={hasOpenLines(cart)} disabled={placing || cart.length === 0} onBooked={resetOrder} />
          )}
          <button type="button" className="btn btn-outline-secondary" onClick={() => setConfirmClear(true)} disabled={cart.length === 0}>
            {t('pos.clearOrder')}
          </button>
          {canHold && (
            <button type="button" className="btn btn-outline-secondary" onClick={() => holdCurrent()} disabled={cart.length === 0}>
              {t('hold.button')}
              {hints && <kbd className="pos-key-hint" aria-hidden="true">F7</kbd>}
            </button>
          )}
          {canAddOpen && (
            <button type="button" className="btn btn-outline-secondary" data-testid="pos-open-item" onClick={() => setOpenItemOpen('add')}>
              <Icon name="pen-to-square" className="me-1" />
              {t('openItem.button')}
            </button>
          )}
          {canHold && heldList.length > 0 && (
            <button type="button" className="btn btn-outline-primary" onClick={() => setHeldOpen(true)}>
              {t('hold.list', { count: heldList.length })}
            </button>
          )}
        </div>
      </aside>

      {/* Phones and tablets: the order is below a long menu, so this bar shows the total and jumps to it. */}
      {cart.length > 0 && (
        <div className="pos-cart-bar d-lg-none" role="region" aria-label={t('pos.orderBar')}>
          <strong className="pos-cart-bar-text">{t('pos.barSummary', { count: itemCount, total: formatMoney(total) })}</strong>
          <button type="button" className="btn btn-primary px-4"
            onClick={() => orderPanel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            {t('pos.reviewOrder')}
          </button>
        </div>
      )}

      <ConfirmDialog open={confirmClear} title={t('pos.clearTitle')} confirmLabel={t('pos.clearConfirm')} danger
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => { setCart([]); setConfirmClear(false); }} />
      <ItemOptionsDialog item={choosing} onCancel={() => setChoosing(null)}
        onAdd={(line) => { addLine(line); setChoosing(null); }} />
      <WeightDialog
        item={weighing}
        quickAmountsKg={orderSettings?.quickAmountsKg}
        quickAmountsLitre={orderSettings?.quickAmountsLitre}
        onCancel={() => setWeighing(null)}
        onAdd={(m) => { addWeighed(weighing, m); setWeighing(null); }}
      />
      <BillDialog orderId={billOrderId} onClose={() => setBillOrderId(null)} />
      <MoveItemsDialog orderId={moveOrderId} onClose={() => setMoveOrderId(null)} onMoved={refreshTables} />
      <ShortcutHelpDialog open={helpOpen} keys={shortcutKeys} hints={hints} onHints={toggleHints} onClose={() => setHelpOpen(false)} />
      <HeldOrdersDialog open={heldOpen} list={heldList} tables={tables} onResume={resumeHeld}
        onRemove={(held) => setHeldList(removeHeld(heldStore, held.id))} onClose={() => setHeldOpen(false)} />
      <OpenItemDialog open={!!openItemOpen} pinOnly={openItemOpen === 'pin'} needsPin={needsOpenPin(userRoles) && !openPin.current}
        maxPrice={openMax(orderSettings)} onAdd={addOpenItem} onClose={() => setOpenItemOpen(null)}
        onPin={(pin) => { openPin.current = pin; setOpenItemOpen(null); showToast(t('openItem.pinSaved')); }} />
      {tableGrid && (
        <div className="pos-overlay" role="presentation" onClick={() => setTableGrid(false)}>
          <div className="pos-dialog pos-dialog-wide d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="pos-table-grid-title" onClick={(e) => e.stopPropagation()}>
            <DialogHeader id="pos-table-grid-title" title={t('pos.tableGrid')} onClose={() => setTableGrid(false)} />
            {tableGrid === 'keys' && (
              <input className="form-control" aria-label={t('keys.tableNumber')} placeholder={t('keys.tableNumberHint')} maxLength={10}
                autoComplete="off" autoFocus value={tableNo} onChange={(e) => setTableNo(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); pickTableByNumber(); } }} />
            )}
            <div className="pos-table-tiles">
              {tables.map((tb) => {
                const status = tb.status ?? 'Free';
                const minutes = tb.since ? minutesSince(tb.since) : null;
                return (
                  <div key={tb.id} className="pos-table-cell">
                    <button type="button" className={`pos-table-tile pos-tile-${status.toLowerCase()}`}
                      aria-pressed={String(tb.id) === selectedTable} aria-label={t('pos.tableName', { number: tb.tableNumber })}
                      onClick={() => { setSelectedTable(String(tb.id)); setTableGrid(false); }}>
                      <span className="pos-tile-number">{tb.tableNumber}</span>
                      <span className="pos-tile-status">
                        {status === 'Occupied' ? t('pos.tileBusy', { token: tb.tokenNumber, minutes: minutes ?? 0 })
                          : status === 'Billed' ? t('pos.tileBilled')
                            : status === 'Paid' ? t('pos.tilePaid', { minutes: minutes ?? 0 }) : t('pos.tileFree')}
                      </span>
                      {reserved[tb.id] && (
                        <span className="pos-tile-reserved">{t('pos.tileReserved', { time: reserved[tb.id].time, name: reserved[tb.id].customerName })}</span>
                      )}
                    </button>
                    {status === 'Paid' && (
                      <button type="button" className="btn btn-outline-secondary btn-sm w-100 mt-1"
                        aria-label={t('pos.customerLeftAt', { number: tb.tableNumber })} onClick={() => clearTable(tb)}>
                        {t('pos.customerLeft')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default POSMenu;
