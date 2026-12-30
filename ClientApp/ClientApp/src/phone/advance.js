// OFFA16b: advance orders: a takeaway or delivery order booked for later (a cake for tomorrow), with money taken before. Rules and messages of
// Modules/Billing/AdvanceOrders.cs. The time before it is due it becomes a normal order by itself: engine.tick(), once a minute while the app is open.
import { bad, conflict, Refusal, text } from './refuse.js';
import { change, insert, one, read, save } from './store.js';
import { paise, rupees } from './money.js';
import { businessDate, counterSettings, isDate } from './shop.js';
import { createOrder, deliveryAddress, mobileOf, pickLines } from './orders.js';
import { currentOf, move, sum } from './till.js';

const MINUTE = 60000;
const DAY = 86400000;
const CHANGED = 'This advance order was changed on another screen.';
const TOO_MUCH = 'The advance can be at most the order value.';
const BAD_TIME = 'Choose a time from 30 minutes to 60 days ahead.';
const gone = () => { throw new Refusal(404, { message: 'Advance order not found.' }); };

export const advanceSettings = (db) => ({ advanceOrdersEnabled: false, advanceLeadMinutes: 60, ...read(db, 'advance') });
export function saveAdvanceSettings(db, body) {
  if (!(body.advanceLeadMinutes >= 15 && body.advanceLeadMinutes <= 1440)) bad('Send to the kitchen from 15 minutes to 24 hours (1440 minutes) before.');
  save(db, 'advance', { advanceOrdersEnabled: body.advanceOrdersEnabled === true, advanceLeadMinutes: Math.round(body.advanceLeadMinutes) });
  return advanceSettings(db);
}
const mustBeOn = (db) => { if (!advanceSettings(db).advanceOrdersEnabled) bad('Advance orders are turned off. The owner can turn them on in Billing settings.'); };

const load = (db, id) => one(db, 'SELECT * FROM advance_order WHERE id = ?', [id]) ?? gone();
const moneyOf = (db, id) => db.all('SELECT * FROM advance_payment WHERE advance_id = ? ORDER BY at, id', [id]);
const liveBill = (db, where, value) => one(db, `SELECT id FROM bill WHERE ${where} = ? AND status <> 'Void'`, [value]) !== null;

function dto(db, a) {
  const payments = moneyOf(db, a.id);
  const paid = sum(payments);
  const used = payments.filter((p) => p.bill_id !== null && liveBill(db, 'id', p.bill_id)).reduce((total, p) => total + p.used, 0);
  const order = a.order_id === null ? null : one(db, 'SELECT token, status FROM orders WHERE id = ?', [a.order_id]);
  const settled = order && (order.status === 'Cancelled' || liveBill(db, 'order_id', a.order_id));
  return {
    id: a.id, orderType: a.type, customerName: a.customer_name, customerPhone: a.customer_phone, deliveryAddress: a.address, scheduledFor: a.due, itemsText: a.items_text, orderValue: rupees(a.value), note: a.note,
    status: a.status, advancePaid: rupees(paid), advanceUsed: rupees(used), toReturn: rupees(a.status === 'Cancelled' ? paid : a.status === 'Released' && settled ? paid - used : 0),
    kitchenOrderId: a.order_id, tokenNumber: order?.token ?? null, releasedAt: a.released_at, releaseProblem: a.problem, cancelReason: a.cancel_reason, version: a.version,
    payments: payments.map((p) => ({ id: p.id, method: p.method, amount: rupees(p.amount), reference: p.reference, receivedAt: p.at, billId: p.bill_id, used: p.used === null ? null : rupees(p.used) })),
  };
}

function takeMoney(db, order, methodName, amount, reference, now) {
  const method = ['Cash', 'Upi'].find((m) => m.toLowerCase() === String(methodName ?? '').trim().toLowerCase()) ?? bad('Choose Cash or UPI for the advance.');
  const words = text(reference);
  if (words?.length > 40) bad('The reference can be at most 40 characters.');
  insert(db, 'advance_payment', { advance_id: order.id, method, amount, reference: words, at: now.toISOString() });
  const shift = method === 'Cash' ? currentOf(db) : null;
  if (shift) move(db, shift, 'In', amount, `Advance from ${order.customer_name}`.slice(0, 100), now);
}

export function book(db, body, now) {
  const again = body.clientOrderId && one(db, 'SELECT * FROM advance_order WHERE client_id = ?', [body.clientOrderId]);
  if (again) return dto(db, again);
  mustBeOn(db);
  const settings = counterSettings(db);
  const type = ['DineIn', 'Takeaway', 'Delivery'].find((t) => t.toLowerCase() === String(body.orderType ?? '').trim().toLowerCase()) ?? bad('Choose Takeaway or Delivery.');
  if (type === 'DineIn') bad('An advance order is for takeaway or delivery.');
  if (type === 'Takeaway' && !settings.takeawayEnabled) bad('Takeaway orders are turned off for this outlet.');
  if (type === 'Delivery' && !settings.deliveryEnabled) bad('Delivery orders are turned off for this outlet.');
  const due = Date.parse(body.scheduledFor ?? '');
  if (!(due >= now.getTime() + 30 * MINUTE && due <= now.getTime() + 60 * DAY)) bad(BAD_TIME);
  const name = text(body.customerName);
  if (!name || name.length > 100) bad("Enter the customer's name.");
  const phone = mobileOf(body.customerPhone) ?? bad("Enter the customer's 10-digit mobile number.");
  const address = type === 'Delivery' ? deliveryAddress(body.deliveryAddress) : null;
  const note = text(body.note);
  if (note?.length > 200) bad('A note can be at most 200 characters.');
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length > 100) bad('An advance order can have at most 100 lines.');
  if (items.some((l) => l.openName != null || l.openPrice != null)) bad('An advance order can have menu items only, not open items.');
  // Checked and priced now; sold out and serving hours count on the day itself.
  const lines = pickLines(db, items, now, true);
  const value = lines.reduce((total, l) => total + l.price * l.quantity, 0);
  const amount = paise(body.advanceAmount ?? 0);
  if (!(amount >= 0)) bad('Enter an advance of 0 or more.');
  if (amount > value) bad(TOO_MUCH);
  const id = insert(db, 'advance_order', {
    type, customer_name: name, customer_phone: phone, address, due: new Date(due).toISOString(), items: JSON.stringify(items), items_text: lines.map((l) => `${l.quantity} x ${l.name}`).join(', ').slice(0, 500),
    value, note, status: 'Booked', client_id: body.clientOrderId ?? null, version: 1,
  });
  if (amount > 0) takeMoney(db, load(db, id), body.advanceMethod, amount, body.reference, now);
  return dto(db, load(db, id));
}

function booked(db, id, version, message) {
  const order = load(db, id);
  if (order.version !== version) conflict(CHANGED);
  if (order.status !== 'Booked') conflict(message);
  return order;
}

export function payAdvance(db, id, body, now) {
  mustBeOn(db);
  const order = booked(db, id, body.version, 'This advance order is already in the kitchen or cancelled. Take the money on its bill.');
  if (!['cash', 'upi'].includes(String(body.method ?? '').trim().toLowerCase())) bad('Choose Cash or UPI for the advance.');
  const amount = paise(body.amount ?? 0);
  if (!(amount > 0)) bad('Enter an amount above 0.');
  if (sum(moneyOf(db, id)) + amount > order.value) bad(TOO_MUCH);
  takeMoney(db, order, body.method, amount, body.reference, now);
  change(db, 'advance_order', id, { version: order.version + 1 });
  return dto(db, load(db, id));
}

export function cancelAdvance(db, id, body) {
  const order = booked(db, id, body.version, 'Only a booked advance order can be cancelled here. Cancel its order on the Orders page.');
  const reason = text(body.reason);
  if (!(reason?.length >= 3 && reason.length <= 200)) bad('Enter why the advance order is cancelled (3 to 200 characters).');
  change(db, 'advance_order', id, { status: 'Cancelled', cancel_reason: reason, version: order.version + 1 });
  return dto(db, load(db, id));
}

// It becomes a normal order with a token.
function release(db, a, now) {
  const order = createOrder(db, { orderType: a.type, customerName: a.customer_name, customerPhone: a.customer_phone, deliveryAddress: a.address, items: JSON.parse(a.items), clientOrderId: a.client_id }, now);
  change(db, 'advance_order', a.id, { order_id: order.id, status: 'Released', released_at: now.toISOString(), problem: null, version: a.version + 1 });
  return { token: order.token, name: a.customer_name, due: a.due };
}
export function releaseNow(db, id, body, now) {
  release(db, booked(db, id, body.version, 'This advance order is already in the kitchen or cancelled.'), now);
  return dto(db, load(db, id));
}
// All that are due. One that cannot be made (sold out) says why and is tried again.
export function releaseDue(db, now) {
  const until = new Date(now.getTime() + advanceSettings(db).advanceLeadMinutes * MINUTE).toISOString();
  return db.all("SELECT * FROM advance_order WHERE status = 'Booked' AND due <= ? ORDER BY due, id", [until]).flatMap((a) => {
    try {
      return [release(db, a, now)];
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      const problem = String(error.body?.message ?? '').slice(0, 200);
      if (problem !== a.problem) change(db, 'advance_order', a.id, { problem });
      return [];
    }
  });
}

// The advance of a bill, up to what is due: [{ id, amount }]. Money of a bill that was voided counts again.
export const advanceFor = (db, orderId) => db.all(`SELECT p.*, a.id AS advance FROM advance_payment p JOIN advance_order a ON a.id = p.advance_id LEFT JOIN bill b ON b.id = p.bill_id
  WHERE a.order_id = ? AND (p.bill_id IS NULL OR b.status = 'Void') ORDER BY p.at, p.id`, [orderId]);

export function advanceOrders(db, query, now) {
  if ((query.from && !isDate(query.from)) || (query.to && !isDate(query.to))) throw new Refusal(400, null);
  const day = (date, more = 0) => new Date(Date.parse(`${date}T00:00:00Z`) + more * DAY).toISOString().slice(0, 10);
  const first = query.from || new Date(now.getTime() + 330 * MINUTE).toISOString().slice(0, 10);
  const last = query.to || day(first, 60);
  if (last < first || Date.parse(last) - Date.parse(first) > 62 * DAY) bad('Choose up to 62 days.');
  const start = (date) => new Date(Date.parse(`${date}T00:00:00Z`) - 330 * MINUTE).toISOString();
  return db.all('SELECT * FROM advance_order WHERE due >= ? AND due < ? ORDER BY due, id', [start(first), start(day(last, 1))]).map((a) => dto(db, a));
}

export const advanceTaken = (db, date) => rupees(sum(db.all('SELECT amount, at FROM advance_payment').filter((p) => businessDate(db, new Date(p.at)) === date)));
