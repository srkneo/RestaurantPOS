// Orders on the phone, with the rules and messages of Modules/Orders/OrderService.cs. Moving, merging and splitting orders of tables: tables.js.
import { bad, conflict, missing, Refusal, text } from './refuse.js';
import { change, insert, next, one } from './store.js';
import { paise, rupees } from './money.js';
import { businessDate, counterSettings, indiaTime, isDate, openItemMost } from './shop.js';
import { user } from './staff.js';
import { isOpen } from './menu.js';
import { idList, priceLine } from './options.js';
import { includesOf } from './combos.js';
import { takeForOrder } from './stock.js';

const PHONE = /^\+?(?=(?:\D*\d){6})[0-9 -]{6,20}$/;
const NEXT = { Received: ['Preparing', 'Ready', 'Served', 'Completed'], Preparing: ['Ready', 'Served', 'Completed'], Ready: ['Preparing', 'Served', 'Completed'], Served: ['Completed'], Completed: [], Cancelled: [] };
export const OPEN = ['Received', 'Preparing', 'Ready', 'Served'];
const CHANGED = 'This order was changed on another screen.';
const BILLED = 'This order has a bill. Void the bill first to change the order.';

const lineDto = (l) => ({
  id: l.id, menuItemId: l.item_id, itemName: l.name, unitPrice: rupees(l.price), quantity: l.quantity, note: l.note, variantId: l.size_id, addOnIds: idList(l.extra_ids), options: l.options,
  stationId: l.station_id, stationName: l.station, round: l.round, includes: l.includes, measure: l.grams === null ? null : l.grams / 1000, choiceIds: idList(l.choice_ids), isOpenItem: Boolean(l.open), complimentary: Boolean(l.free),
});
export const linesOf = (db, id) => db.all('SELECT * FROM order_item WHERE order_id = ? ORDER BY id', [id]);
const tableOf = (db, id) => (id === null ? null : one(db, 'SELECT id, number AS tableNumber FROM dining_table WHERE id = ?', [id]));
export const orderDto = (db, o) => ({
  id: o.id, tokenNumber: o.token, tableId: o.table_id, table: tableOf(db, o.table_id), status: o.status, createdAt: o.created_at, items: linesOf(db, o.id).map(lineDto), orderType: o.type,
  customerName: o.customer_name, customerPhone: o.customer_phone, businessDate: o.date, version: o.version, cancelReason: o.cancel_reason, takenBy: o.taken_by,
  readyAt: o.ready_at, calledAt: o.called_at, deliveryAddress: o.address, guests: o.guests,
});
export const orderOf = (db, id) => one(db, 'SELECT * FROM orders WHERE id = ?', [id]) ?? missing();

export function ordersOf(db, date, now) {
  if (date && !isDate(date)) bad('Use date=YYYY-MM-DD.');
  return db.all('SELECT * FROM orders WHERE date = ? ORDER BY token', [date || businessDate(db, now)]).map((o) => orderDto(db, o));
}

// Name, price and GST are copied from the menu, so a later menu change never alters this order.
// later: an advance order is priced today; whether a dish is sold out counts on its own day.
export function pickLines(db, wanted, now, later = false) {
  if (!Array.isArray(wanted) || wanted.length === 0) bad('Order must contain at least one item.');
  const most = counterSettings(db).maxItemQuantity;
  wanted.forEach((l) => {
    const quantity = l.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > most) bad(`Quantity must be between 1 and ${most}.`);
    if (l.note?.length > 200) bad('A note can be at most 200 characters.');
  });
  return wanted.map((l) => {
    const rest = { quantity: l.quantity ?? 1, note: text(l.note) };
    if (l.openName != null || l.openPrice != null) {
      const name = text(l.openName);
      if (!name || name.length > 60) bad('Give the open item a name (1 to 60 characters).');
      const price = paise(l.openPrice ?? 0);
      if (!(price > 0 && price <= openItemMost(db))) bad(`The open item price must be more than 0 and at most ${rupees(openItemMost(db))}.`);
      return { item_id: 0, name, price, rate: 500, outside_gst: 0, open: 1, ...rest };
    }
    const item = one(db, 'SELECT i.*, c.opens, c.closes, s.name AS station FROM item i LEFT JOIN category c ON c.id = i.category_id LEFT JOIN station s ON s.id = i.station_id WHERE i.id = ? AND i.deleted = 0', [l.menuItemId ?? 0]);
    if (!item) bad('An item in the order is not on the menu.');
    if (!item.available && !later) bad(`${item.name} is sold out.`);
    if (!later && !isOpen(item.opens, item.closes, indiaTime(now))) bad(`${item.name} is served only ${item.opens}-${item.closes}.`);
    return { item_id: item.id, ...priceLine(db, item, l), includes: includesOf(db, item.id), rate: item.rate, outside_gst: item.outside_gst, station_id: item.station_id, station: item.station, open: 0, ...rest };
  });
}

const WHY_OFF = { DineIn: 'Dine-in', Takeaway: 'Takeaway', Delivery: 'Delivery' };
// Modules/Orders/DeliveryRules.cs: 10 digits, starting 6 to 9; the address on one line.
export function mobileOf(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '').replace(/^(91(?=\d{10}$)|0(?=\d{10}$))/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
const NEEDS_MOBILE = "Enter the customer's 10-digit mobile number for a delivery order.";
export function deliveryAddress(value) {
  const address = String(value ?? '').split(/\s+/).filter(Boolean).join(' ');
  return address.length >= 5 && address.length <= 300 ? address : bad('Enter the delivery address (5 to 300 characters).');
}
function deliveryOf(body, name, phone) {
  if (body.table > 0) bad('A delivery order has no table. Choose Dine-in for a table.');
  if (!name) bad("Enter the customer's name for a delivery order.");
  const mobile = mobileOf(phone) ?? bad(NEEDS_MOBILE);
  return { customer_phone: mobile, address: deliveryAddress(body.deliveryAddress) };
}
function tableFor(db, body, settings) {
  if (!(body.table > 0)) return settings.simpleCounter ? null : bad('Choose a table for a dine-in order.');
  return one(db, 'SELECT id FROM dining_table WHERE id = ? AND active = 1', [body.table])?.id ?? bad('That table does not exist or is not in use.');
}
// Modules/Orders/Guests.cs.
function guestsOf(type, guests, settings) {
  if (type !== 'DineIn') return guests == null ? null : bad('The number of guests is only for dine-in orders.');
  if (guests != null && !(Number.isInteger(guests) && guests >= 1 && guests <= 99)) bad('The number of guests must be from 1 to 99.');
  if (guests == null && !settings.simpleCounter && settings.askGuests === 'required') bad('Enter the number of guests for a dine-in order.');
  return guests ?? null;
}
// The newest address of a mobile number, so that the POS can fill it in.
export function lastAddress(db, phone) {
  const mobile = mobileOf(phone) ?? bad(NEEDS_MOBILE);
  return one(db, "SELECT customer_name AS customerName, address AS deliveryAddress FROM orders WHERE type = 'Delivery' AND customer_phone = ? AND address IS NOT NULL ORDER BY id DESC LIMIT 1", [mobile]);
}

export function createOrder(db, body, now) {
  const again = body.clientOrderId && one(db, 'SELECT * FROM orders WHERE client_id = ?', [body.clientOrderId]);
  if (again) return again;
  const settings = counterSettings(db);
  const type = body.orderType ?? settings.defaultOrderType;
  if (!settings[`${type[0].toLowerCase()}${type.slice(1)}Enabled`]) bad(`${WHY_OFF[type] ?? 'These'} orders are turned off for this outlet.`);
  const [name, phone] = [text(body.customerName), text(body.customerPhone)];
  if (name?.length > 100) bad('Customer name can be at most 100 characters.');
  if (phone && !PHONE.test(phone)) bad('Enter a valid phone number.');
  const more = { customer_phone: phone };
  if (type === 'Delivery') Object.assign(more, deliveryOf(body, name, phone));
  else if (type === 'DineIn') more.table_id = tableFor(db, body, settings);
  else if (settings.takeawayNeedsName && !settings.simpleCounter && !name) bad("Enter the customer's name for a takeaway order.");
  more.guests = guestsOf(type, body.guests, settings);
  const lines = pickLines(db, body.items, now);
  const date = businessDate(db, now);
  const id = insert(db, 'orders', {
    token: next(db, `token-${date}`, settings.firstToken), status: 'Received', type, customer_name: name, ...more, date,
    created_at: now.toISOString(), version: 1, client_id: body.clientOrderId ?? null, taken_by: user(db).name,
  });
  lines.forEach((line) => insert(db, 'order_item', { order_id: id, round: 1, ...line }));
  return orderOf(db, id);
}

const billOf = (db, id) => one(db, "SELECT * FROM bill WHERE order_id = ? AND status <> 'Void'", [id]);
function forChange(db, id, version) {
  const order = orderOf(db, id);
  if (order.version !== version) conflict(CHANGED);
  if (order.status !== 'Received') conflict('Cooking has started, so this order can no longer be changed.', { code: 'cooking-started' });
  if (billOf(db, id)) conflict(BILLED, { code: 'billed' });
  return order;
}

export function changeLines(db, id, body, now) {
  const order = forChange(db, id, body.version);
  const lines = pickLines(db, body.items, now);
  db.run('DELETE FROM order_item WHERE order_id = ?', [id]);
  lines.forEach((line) => insert(db, 'order_item', { order_id: id, round: 1, ...line }));
  change(db, 'orders', id, { version: order.version + 1 });
  return orderDto(db, orderOf(db, id));
}

// A forgotten dish on an open order, also when its bill is printed but nothing is paid. The caller works the bill out again.
export function addItems(db, id, body, now) {
  const order = orderOf(db, id);
  if (order.version !== body.version) conflict(CHANGED);
  if (['Completed', 'Cancelled'].includes(order.status)) conflict('This order is closed. Place a new order instead.', { code: 'cooking-started' });
  const bill = billOf(db, id);
  if (bill && (bill.status !== 'Unpaid' || one(db, 'SELECT id FROM payment WHERE bill_id = ?', [bill.id]))) conflict(BILLED, { code: 'billed' });
  const lines = pickLines(db, body.items, now);
  const round = 1 + (one(db, 'SELECT MAX(round) AS n FROM order_item WHERE order_id = ?', [id]).n ?? 0);
  lines.forEach((line) => insert(db, 'order_item', { order_id: id, round, ...line }));
  change(db, 'orders', id, { version: order.version + 1, ...(['Ready', 'Served'].includes(order.status) && { status: 'Received', ready_at: null, called_at: null }) });
  return bill;
}

export function cancelOrder(db, id, body) {
  const order = forChange(db, id, body.version);
  const reason = text(body.reason);
  if (!reason) bad('Give a reason for cancelling.');
  if (reason.length > 200) bad('The reason can be at most 200 characters.');
  change(db, 'orders', id, { status: 'Cancelled', cancel_reason: reason, version: order.version + 1 });
  return orderDto(db, orderOf(db, id));
}

export const SETTLED = "SELECT b.order_id FROM bill b LEFT JOIN due d ON d.bill_id = b.id WHERE b.status = 'Paid' OR (b.status = 'Unpaid' AND d.bill_id IS NOT NULL)";
export const isSettled = (db, orderId) => one(db, `SELECT 1 AS yes WHERE ? IN (${SETTLED})`, [orderId]) !== null;

export function setStatus(db, id, status, version, now) {
  const order = orderOf(db, id);
  if (version != null && version !== order.version) conflict(CHANGED);
  if (!NEXT[order.status].includes(status)) throw new Refusal(400, { message: `Cannot change status from ${order.status} to ${status}` });
  // The food is out and the bill is paid or on khata: nothing is left to do.
  if (status === 'Served' && isSettled(db, id)) { setStatus(db, id, 'Completed', null, now); return; }
  const ready = status === 'Ready' ? { ready_at: now.toISOString() } : status === 'Preparing' ? { ready_at: null } : status === 'Completed' ? { done_at: now.toISOString() } : {};
  change(db, 'orders', id, { status, version: order.version + 1, ...ready });
  if (status === 'Completed') takeForOrder(db, order, now);
}

// OFFA16c: a ready token is called out again on the token screen (POST /api/tokens/:n/call).
export function callToken(db, id, now) {
  const order = orderOf(db, id);
  if (order.status !== 'Ready') conflict('Only a ready token can be called.', { code: 'not-ready' });
  if (order.called_at && now.getTime() - Date.parse(order.called_at) < 10000) throw new Refusal(429, { code: 'call-too-soon', message: 'Please wait a few seconds before calling this token again.' });
  change(db, 'orders', id, { called_at: now.toISOString() });
  return { orderId: order.id, tokenNumber: order.token, calledAt: now.toISOString() };
}
