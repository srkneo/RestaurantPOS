// OFFA16a: tables on the phone. Rules and messages of Modules/Orders/TableEndpoints.cs, TableBoard.cs and OrderService.cs (move, move items, merge, split).
import { bad, checkFields, conflict, missing, text } from './refuse.js';
import { change, insert, next, one } from './store.js';
import { rupees } from './money.js';
import { businessDate, counterSettings } from './shop.js';
import { linesOf, orderDto, orderOf, OPEN, setStatus } from './orders.js';

const CHANGED = 'This order was changed on another screen.';
const CLOSED = 'This order is closed.';
const BILLED = 'This order has a bill. Void the bill first to change the order.';
const closed = () => conflict(CLOSED, { code: 'cooking-started' });
const billed = (message = BILLED) => conflict(message, { code: 'billed' });
const isOpen = (order) => OPEN.includes(order.status);
const openList = OPEN.map((s) => `'${s}'`).join(', ');
const billOf = (db, orderId) => one(db, "SELECT b.*, d.at AS due_at, d.bill_id AS due FROM bill b LEFT JOIN due d ON d.bill_id = b.id WHERE b.order_id = ? AND b.status <> 'Void'", [orderId]);
const isSettled = (bill) => Boolean(bill) && (bill.status === 'Paid' || bill.due !== null);

// ---- the list of tables ----
const tableDto = (t, used = false) => ({ id: t.id, tableNumber: t.number, isActive: Boolean(t.active), sortOrder: t.sort, used, section: t.section });
const used = (db, id) => one(db, 'SELECT id FROM orders WHERE table_id = ? LIMIT 1', [id]) !== null;
export const allTables = (db) => db.all('SELECT * FROM dining_table ORDER BY sort, id').map((t) => tableDto(t, used(db, t.id)));
const tableRow = (db, id) => one(db, 'SELECT * FROM dining_table WHERE id = ?', [id]);

export function saveTable(db, body, id = null) {
  if (id !== null && !tableRow(db, id)) missing();
  const errors = {};
  const [number, section] = [text(body.tableNumber), text(body.section)];
  if (!number || number.length > 20) errors.tablenumber = ['Enter a table number of up to 20 characters.'];
  else if (one(db, 'SELECT id FROM dining_table WHERE number = ? AND id <> ?', [number, id ?? 0])) errors.tablenumber = ['A table with this number already exists.'];
  if (section?.length > 40) errors.section = ['Enter a floor or section name of up to 40 characters.'];
  checkFields(errors);
  const row = { number, active: body.isActive === false ? 0 : 1, sort: Number(body.sortOrder) || 0, section };
  if (id !== null) change(db, 'dining_table', id, row);
  return tableDto(tableRow(db, id ?? insert(db, 'dining_table', row)));
}
export function removeTable(db, id) {
  if (!tableRow(db, id)) missing();
  if (used(db, id)) conflict('This table has orders, so it cannot be deleted. Mark it not in use instead.');
  db.run('DELETE FROM dining_table WHERE id = ?', [id]);
}

// ---- which table is free, running, billed or paid. Only orders of today hold a table; a paid one until the guests left ----
const held = (db, tableId, now) => db.all(`SELECT * FROM orders WHERE table_id = ? AND date = ? AND freed_at IS NULL AND status <> 'Cancelled' ORDER BY id DESC`, [tableId, businessDate(db, now)]);
const isFree = (db, tableId, now, except = 0) => held(db, tableId, now).every((o) => o.id === except);

export const tableBoard = (db, now) => db.all('SELECT * FROM dining_table WHERE active = 1 ORDER BY sort, id').map((t) => {
  const list = held(db, t.id, now);
  const order = list.find(isOpen);
  const tile = (status, o, since, more) => ({ id: t.id, tableNumber: t.number, status, orderId: null, tokenNumber: o?.token ?? null, orderVersion: null, since, section: t.section, amount: null, ...more });
  if (order) {
    const bill = billOf(db, order.id);
    const running = { orderId: order.id, orderVersion: order.version };
    if (isSettled(bill)) return tile('Paid', order, bill.paid_at ?? bill.due_at ?? order.created_at, running);
    const amount = bill ? bill.total : linesOf(db, order.id).reduce((sum, l) => sum + l.quantity * l.price, 0);
    return tile(bill ? 'Billed' : 'Occupied', order, order.created_at, { ...running, amount: rupees(amount) });
  }
  return list.length ? tile('Paid', list[0], list[0].done_at ?? list[0].created_at) : tile('Free', null, null);
});

// Customer left. Paid orders that the kitchen did not mark are done with it.
export function clearTable(db, id, now) {
  held(db, id, now).filter((o) => isOpen(o) && isSettled(billOf(db, o.id))).forEach((o) => setStatus(db, o.id, 'Completed', null, now));
  const orders = held(db, id, now).reverse();
  const open = orders.find(isOpen);
  if (open) conflict(`Token ${open.token} on this table is still open. Take payment (or mark the food delivered) first.`);
  orders.forEach((o) => change(db, 'orders', o.id, { freed_at: now.toISOString() }));
}

// ---- running orders between tables ----
function toUse(db, id) {
  const table = tableRow(db, id ?? 0);
  return table?.active ? table : bad('Choose a table that is in use.');
}
const same = (order, version) => { if (order.version !== version) conflict(CHANGED); };
const saved = (db, id) => orderDto(db, orderOf(db, id));

export function moveOrder(db, id, body, now) {
  const order = orderOf(db, id);
  same(order, body.version);
  if (order.type !== 'DineIn') bad('Only dine-in orders have a table.');
  if (!isOpen(order)) closed();
  if (order.table_id === body.tableId) bad('The order is already on this table.');
  const table = toUse(db, body.tableId);
  if (!isFree(db, table.id, now, id)) bad(`Table ${table.number} already has an open order.`);
  change(db, 'orders', id, { table_id: table.id, version: order.version + 1 });
  return saved(db, id);
}

// A line goes to another order as a new line: all of it, or a part of its quantity.
function giveLine(db, line, quantity, orderId, round) {
  const { id, ...rest } = line;
  insert(db, 'order_item', { ...rest, order_id: orderId, quantity, round });
  if (quantity === line.quantity) db.run('DELETE FROM order_item WHERE id = ?', [id]);
  else change(db, 'order_item', id, { quantity: line.quantity - quantity });
}
const lastRound = (db, id) => one(db, 'SELECT COALESCE(MAX(round), 0) AS n FROM order_item WHERE order_id = ?', [id]).n;
const stage = (status) => ({ Received: 0, Preparing: 1 }[status] ?? 2);
// The kitchen still has to finish what came over.
const backTo = (from, order) => (stage(from.status) < stage(order.status) ? { status: from.status, ...(from.status !== 'Ready' && { ready_at: null, called_at: null }) } : {});

function newOrder(db, from, more, now) {
  const date = businessDate(db, now);
  return insert(db, 'orders', {
    token: next(db, `token-${date}`, counterSettings(db).firstToken), status: from.status, type: from.type, customer_name: from.customer_name, customer_phone: from.customer_phone, date,
    created_at: now.toISOString(), version: 1, client_id: null, ready_at: from.ready_at, called_at: from.called_at, table_id: from.table_id, address: from.address, ...more,
  });
}
function chosenLines(db, id, lines) {
  if (new Set(lines.map((l) => l.orderItemId)).size !== lines.length) bad('Each item can be chosen once.');
  const all = linesOf(db, id);
  return lines.map((l) => {
    const line = all.find((x) => x.id === l.orderItemId) ?? bad('An item is not on this order any more. Open the order again.');
    if (l.quantity > line.quantity) bad(`Only ${line.quantity} x ${line.name} on this order.`);
    return { line, quantity: l.quantity };
  });
}

// One kitchen round or some items: a new round on the running order of the other table, or a new order there.
export function moveItems(db, id, body, now) {
  const source = orderOf(db, id);
  same(source, body.version);
  if (source.type !== 'DineIn' || source.table_id === null) bad('Only dine-in orders on a table can move items.');
  if (!isOpen(source)) closed();
  if (billOf(db, id)) billed('Bill printed: void the bill first to move items.');
  if (source.table_id === body.targetTableId) bad('Choose another table.');
  const table = toUse(db, body.targetTableId);
  const lines = Array.isArray(body.lines) ? body.lines : [];
  if ((body.round != null) === lines.length > 0) bad('Choose a KOT round or the items to move.');
  let moving;
  if (body.round != null) {
    moving = linesOf(db, id).filter((l) => l.round === body.round).map((line) => ({ line, quantity: line.quantity }));
    if (!moving.length) bad(`This order has no KOT round ${body.round}.`);
  } else {
    if (lines.some((l) => !(l.quantity > 0))) bad('Each quantity must be at least 1.');
    moving = chosenLines(db, id, lines);
  }
  const there = held(db, table.id, now);
  const target = there.filter(isOpen).at(-1);
  if (!target && there.length) bad(`Table ${table.number} is not free yet. Mark the guests as left first.`);
  if (target && billOf(db, target.id)) billed(`Bill printed on table ${table.number}: choose another table.`);
  const targetId = target?.id ?? newOrder(db, source, { table_id: table.id, address: null, taken_by: source.taken_by }, now);
  const round = lastRound(db, targetId) + 1;
  if (target) change(db, 'orders', targetId, { ...backTo(source, target), version: target.version + 1 });
  moving.forEach(({ line, quantity }) => giveLine(db, line, quantity, targetId, round));
  const empty = !linesOf(db, id).length;
  change(db, 'orders', id, { version: source.version + 1, ...(empty && { status: 'Cancelled', cancel_reason: `Moved to table ${table.number}` }) });
  return { source: saved(db, id), target: saved(db, targetId) };
}

function openOrder(db, id, version) {
  const order = orderOf(db, id);
  same(order, version);
  if (!isOpen(order)) closed();
  if (billOf(db, id)) billed();
  return order;
}

export function mergeOrders(db, id, body) {
  if (id === body.fromOrderId) bad('Choose another order to merge.');
  const order = openOrder(db, id, body.version);
  const from = openOrder(db, body.fromOrderId ?? 0, body.fromVersion);
  const offset = lastRound(db, id);
  linesOf(db, from.id).forEach((line) => giveLine(db, line, line.quantity, id, line.round + offset));
  change(db, 'orders', id, { ...backTo(from, order), version: order.version + 1 });
  change(db, 'orders', from.id, { status: 'Cancelled', cancel_reason: `Merged into token ${order.token}`, version: from.version + 1 });
  return saved(db, id);
}

// Some items leave for a new order (new token, same table) with its own bill.
export function splitOrder(db, id, body, now) {
  const order = openOrder(db, id, body.version);
  const lines = (Array.isArray(body.lines) ? body.lines : []).filter((l) => l.quantity > 0);
  if (!lines.length) bad('Choose the items to split off.');
  const moving = chosenLines(db, id, lines);
  const count = (list) => list.reduce((sum, l) => sum + l.quantity, 0);
  if (count(lines) >= count(linesOf(db, id))) bad('Keep at least one item on this order. To move everything, use Move table.');
  const made = newOrder(db, order, {}, now);
  moving.forEach(({ line, quantity }) => giveLine(db, line, quantity, made, line.round));
  change(db, 'orders', id, { version: order.version + 1 });
  return saved(db, made);
}
