// Orders on the phone, with the rules and messages of Modules/Orders/OrderService.cs. No tables, kitchen screen or several devices here.
import { bad, conflict, missing, Refusal, text } from './refuse.js';
import { change, insert, next, one } from './store.js';
import { paise, rupees } from './money.js';
import { businessDate, counterSettings, indiaTime, isDate, openItemMost, owner } from './shop.js';
import { isOpen } from './menu.js';
import { idList, priceLine } from './options.js';
import { includesOf } from './combos.js';
import { takeForOrder } from './stock.js';

const PHONE = /^\+?(?=(?:\D*\d){6})[0-9 -]{6,20}$/;
const NEXT = { Received: ['Preparing', 'Ready', 'Served', 'Completed'], Preparing: ['Ready', 'Served', 'Completed'], Ready: ['Preparing', 'Served', 'Completed'], Served: ['Completed'], Completed: [], Cancelled: [] };
const CHANGED = 'This order was changed on another screen.';
const BILLED = 'This order has a bill. Void the bill first to change the order.';

const lineDto = (l) => ({
  id: l.id, menuItemId: l.item_id, itemName: l.name, unitPrice: rupees(l.price), quantity: l.quantity, note: l.note, variantId: l.size_id, addOnIds: idList(l.extra_ids), options: l.options,
  stationId: null, stationName: null, round: l.round, includes: l.includes, measure: l.grams === null ? null : l.grams / 1000, choiceIds: idList(l.choice_ids), isOpenItem: Boolean(l.open), complimentary: Boolean(l.free),
});
export const linesOf = (db, id) => db.all('SELECT * FROM order_item WHERE order_id = ? ORDER BY id', [id]);
export const orderDto = (db, o) => ({
  id: o.id, tokenNumber: o.token, tableId: null, table: null, status: o.status, createdAt: o.created_at, items: linesOf(db, o.id).map(lineDto), orderType: o.type,
  customerName: o.customer_name, customerPhone: o.customer_phone, businessDate: o.date, version: o.version, cancelReason: o.cancel_reason, takenBy: o.taken_by,
  readyAt: o.ready_at, calledAt: null, deliveryAddress: null, guests: null,
});
export const orderOf = (db, id) => one(db, 'SELECT * FROM orders WHERE id = ?', [id]) ?? missing();

export function ordersOf(db, date, now) {
  if (date && !isDate(date)) bad('Use date=YYYY-MM-DD.');
  return db.all('SELECT * FROM orders WHERE date = ? ORDER BY token', [date || businessDate(db, now)]).map((o) => orderDto(db, o));
}

// Name, price and GST are copied from the menu, so a later menu change never alters this order.
function pickLines(db, wanted, now) {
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
    const item = one(db, 'SELECT i.*, c.opens, c.closes FROM item i LEFT JOIN category c ON c.id = i.category_id WHERE i.id = ? AND i.deleted = 0', [l.menuItemId ?? 0]);
    if (!item) bad('An item in the order is not on the menu.');
    if (!item.available) bad(`${item.name} is sold out.`);
    if (!isOpen(item.opens, item.closes, indiaTime(now))) bad(`${item.name} is served only ${item.opens}-${item.closes}.`);
    return { item_id: item.id, ...priceLine(db, item, l), includes: includesOf(db, item.id), rate: item.rate, outside_gst: item.outside_gst, open: 0, ...rest };
  });
}

export function createOrder(db, body, now) {
  const again = body.clientOrderId && one(db, 'SELECT * FROM orders WHERE client_id = ?', [body.clientOrderId]);
  if (again) return again;
  const settings = counterSettings(db);
  const type = body.orderType ?? settings.defaultOrderType;
  if (type === 'DineIn') bad('Dine-in orders are turned off for this outlet.');
  if (type !== 'Takeaway') bad('Delivery orders are turned off for this outlet.');
  const [name, phone] = [text(body.customerName), text(body.customerPhone)];
  if (name?.length > 100) bad('Customer name can be at most 100 characters.');
  if (phone && !PHONE.test(phone)) bad('Enter a valid phone number.');
  if (settings.takeawayNeedsName && !name) bad("Enter the customer's name for a takeaway order.");
  const lines = pickLines(db, body.items, now);
  const date = businessDate(db, now);
  const id = insert(db, 'orders', {
    token: next(db, `token-${date}`, settings.firstToken), status: 'Received', type, customer_name: name, customer_phone: phone, date,
    created_at: now.toISOString(), version: 1, client_id: body.clientOrderId ?? null, taken_by: owner(db).name,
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
  change(db, 'orders', id, { version: order.version + 1, ...(['Ready', 'Served'].includes(order.status) && { status: 'Received', ready_at: null }) });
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

export function setStatus(db, id, status, version, now) {
  const order = orderOf(db, id);
  if (version != null && version !== order.version) conflict(CHANGED);
  if (!NEXT[order.status].includes(status)) throw new Refusal(400, { message: `Cannot change status from ${order.status} to ${status}` });
  const ready = status === 'Ready' ? { ready_at: now.toISOString() } : status === 'Preparing' ? { ready_at: null } : {};
  change(db, 'orders', id, { status, version: order.version + 1, ...ready });
  if (status === 'Completed') takeForOrder(db, order, now);
}
