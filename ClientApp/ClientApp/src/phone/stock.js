// OFFA15: stock (milk, paneer, cups ...), recipes and dishes sold straight from stock. Rules and messages of Modules/Inventory; what a sale takes as in
// Shared/AppDbContext.Recipes.cs. Quantities are whole thousandths (1.5 kg = 1500), money is paise. A sale is never stopped by stock: it may go below
// zero, and the next count puts it right.
import { bad, checkFields, missing, text } from './refuse.js';
import { change, insert, one } from './store.js';
import { divide, paise, rupees } from './money.js';
import { isDate } from './shop.js';
import { user } from './staff.js';

const UNITS = ['kg', 'g', 'l', 'ml', 'pcs', 'pack', 'box', 'dozen'];
const KINDS = ['Purchase', 'Used', 'Waste', 'Count'];
const MOST = 1000000000;
const DAY = 86400000;
const wrong = (field, message) => checkFields({ [field]: [message] });
const out = (m) => m / 1000;
const orNull = (value, show) => (value === null ? null : show(value));

// 1.0005 -> 1001: the text of the number is moved, because 1.0005 * 1000 is a little less in a computer.
export function thousandths(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  const moved = Number(`${Math.abs(n)}e3`);
  return Math.sign(n) * Math.round(Number.isNaN(moved) ? Math.abs(n) * 1000 : moved);
}

// Stock counts calendar days, also for a shop whose business day ends after midnight.
const today = (now) => new Date(now.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
const startOf = (date) => new Date(Date.parse(`${date}T00:00:00Z`) - 5.5 * 3600000).toISOString();
const later = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const daysFrom = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

const itemDto = (s) => ({ id: s.id, name: s.name, unit: s.unit, quantity: out(s.quantity), lowLevel: out(s.low), costPerUnit: orNull(s.cost, rupees), isLow: s.low > 0 && s.quantity <= s.low });
const itemOf = (db, id) => one(db, 'SELECT * FROM stock_item WHERE id = ? AND deleted = 0', [id]);
export const stockList = (db) => db.all('SELECT * FROM stock_item WHERE deleted = 0 ORDER BY name COLLATE NOCASE, id').map(itemDto);

function checkItem(db, body, id) {
  const name = text(body.name) ?? '';
  if (!name || name.length > 60) wrong('name', 'Enter a name of up to 60 characters.');
  const unit = UNITS.find((u) => u === String(body.unit ?? '').trim().toLowerCase()) ?? wrong('unit', 'Choose a unit from the list.');
  const low = thousandths(body.lowLevel ?? 0);
  if (!(low >= 0 && low <= MOST)) wrong('lowLevel', 'Enter a low level from 0 up to 10,00,000.');
  if (stockList(db).some((s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase())) wrong('name', 'An item with this name is already in stock.');
  return { name, unit, low };
}
// Writes the new quantity and the line in the history.
function write(db, item, row, now) {
  const after = item.quantity + row.change;
  change(db, 'stock_item', item.id, { quantity: after });
  insert(db, 'stock_move', { stock_id: item.id, after, who: user(db).name, at: now.toISOString(), ...row });
}

export function addStock(db, body, now) {
  const row = checkItem(db, body, null);
  const opening = thousandths(body.quantity ?? 0);
  if (!(opening >= 0 && opening <= MOST)) wrong('quantity', 'Enter a quantity from 0 up to 10,00,000.');
  const id = insert(db, 'stock_item', { ...row, quantity: 0 });
  if (opening > 0) write(db, itemOf(db, id), { kind: 'Count', change: opening, note: 'Opening stock' }, now);
  return itemDto(itemOf(db, id));
}
export function changeStock(db, id, body) {
  if (!itemOf(db, id)) missing();
  change(db, 'stock_item', id, checkItem(db, body, id));
  return itemDto(itemOf(db, id));
}
// Leaves the list; its history stays.
export function removeStock(db, id) {
  if (!itemOf(db, id)) missing();
  change(db, 'stock_item', id, { deleted: 1 });
}

// First expiry first out: what leaves the shelf comes from the delivery that expires first.
function takeFromBatches(db, stockId, amount) {
  let rest = amount;
  db.all('SELECT * FROM stock_move WHERE stock_id = ? AND expires IS NOT NULL AND remaining > 0 ORDER BY expires, id', [stockId]).forEach((b) => {
    const take = Math.min(b.remaining, rest);
    if (take > 0) change(db, 'stock_move', b.id, { remaining: b.remaining - take });
    rest -= take;
  });
}

function expiryOf(body, now) {
  const batch = text(body.batch);
  if (batch?.length > 30) wrong('batch', 'The batch can be at most 30 characters.');
  const expires = text(body.expiresOn);
  if (!expires) {
    if (batch) wrong('expiresOn', 'Enter the expiry date of this batch.');
    return {};
  }
  if (!isDate(expires)) wrong('expiresOn', 'Enter the expiry date like 2026-12-31.');
  const day = today(now);
  if (expires < day) wrong('expiresOn', 'This date is already past. Record expired stock as waste.');
  if (expires > `${Number(day.slice(0, 4)) + 10}${day.slice(4)}`) wrong('expiresOn', 'Enter an expiry date within 10 years.');
  return { expires, batch };
}

export function moveStock(db, id, body, now) {
  const kind = KINDS.find((k) => k.toLowerCase() === String(body.kind ?? '').trim().toLowerCase()) ?? wrong('kind', 'Choose purchase, used, waste or count.');
  const count = kind === 'Count';
  const quantity = thousandths(body.quantity ?? -1);
  if (!(count ? quantity >= 0 : quantity > 0)) wrong('quantity', count ? 'Enter the quantity you counted.' : 'Enter a quantity above 0.');
  if (quantity > MOST) wrong('quantity', 'Enter a quantity up to 10,00,000.');
  const cost = body.cost == null ? null : paise(body.cost);
  if (cost !== null && !(cost >= 0 && cost <= 100000000)) wrong('cost', 'Enter a cost from 0 up to 10,00,000.');
  const note = text(body.note);
  if (note?.length > 100) wrong('note', 'The note can be at most 100 characters.');
  const bought = kind === 'Purchase';
  const supplier = bought ? text(body.supplier) : null;
  if (supplier?.length > 60) wrong('supplier', 'The supplier name can be at most 60 characters.');
  const { expires = null, batch = null } = bought ? expiryOf(body, now) : {};
  const item = itemOf(db, id) ?? missing();
  const difference = bought ? quantity : count ? quantity - item.quantity : -quantity;
  if (item.quantity + difference < 0) wrong('quantity', `Only ${out(item.quantity)} ${item.unit} in stock.`);
  if (difference < 0) takeFromBatches(db, id, -difference);
  if (bought && cost > 0) change(db, 'stock_item', id, { cost: divide(BigInt(cost) * 1000n, quantity) });
  write(db, item, { kind, change: difference, cost: bought ? cost : null, note, supplier, expires, batch, remaining: expires ? quantity : null }, now);
  return itemDto(itemOf(db, id));
}

export function movesOf(db, id, query) {
  if (!itemOf(db, id)) missing();
  const take = Math.min(Math.max(Number(query.take ?? 50) || 0, 1), 200);
  return db.all('SELECT * FROM stock_move WHERE stock_id = ? ORDER BY at DESC, id DESC LIMIT ?', [id, take]).map((m) => ({
    id: m.id, kind: m.kind, change: out(m.change), quantityAfter: out(m.after), cost: orNull(m.cost, rupees), note: m.note, at: m.at, by: m.who, supplier: m.supplier,
    expiresOn: m.expires, batch: m.batch, remaining: orNull(m.remaining, out),
  }));
}

// ---- what expired or expires soon ----
export function expiry(db, query, now) {
  const days = Math.min(Math.max(Number(query.days ?? 7) || 0, 0), 90);
  const day = today(now);
  const lines = db.all(`SELECT m.*, s.name, s.unit FROM stock_move m JOIN stock_item s ON s.id = m.stock_id
    WHERE s.deleted = 0 AND m.expires IS NOT NULL AND m.remaining > 0 AND m.expires <= ? ORDER BY m.expires, s.name COLLATE NOCASE, m.id`, [later(day, days)])
    .map((m) => ({ batchId: m.id, stockItemId: m.stock_id, item: m.name, unit: m.unit, batch: m.batch, expiresOn: m.expires, daysLeft: daysFrom(day, m.expires), remaining: out(m.remaining) }));
  return { today: day, days, expired: lines.filter((l) => l.daysLeft < 0), expiring: lines.filter((l) => l.daysLeft >= 0) };
}
export function wasteBatch(db, id, now) {
  const batch = one(db, 'SELECT * FROM stock_move WHERE id = ? AND expires IS NOT NULL', [id]) ?? missing();
  const item = itemOf(db, batch.stock_id) ?? missing();
  if (!(batch.remaining > 0)) wrong('batch', 'Nothing is left of this batch.');
  const amount = Math.min(batch.remaining, Math.max(item.quantity, 0));
  change(db, 'stock_move', id, { remaining: 0 });
  if (amount > 0) write(db, item, { kind: 'Waste', change: -amount, note: `Expired ${batch.batch ? `${batch.batch} ` : ''}${batch.expires}` }, now);
  return itemDto(itemOf(db, item.id));
}

// ---- the report ----
const add = (list, key) => list.reduce((sum, m) => sum + (m[key] ?? 0), 0);
export function stockReport(db, query, now) {
  const [from, to] = [text(query.from), text(query.to)];
  if (from && !isDate(from)) bad('Use from=YYYY-MM-DD.');
  if (to && !isDate(to)) bad('Use to=YYYY-MM-DD.');
  const end = to ?? from ?? today(now);
  const start = from ?? end;
  if (end < start) bad('The end date is before the start date.');
  if (daysFrom(start, end) + 1 > 92) bad('Choose at most 92 days.');
  const moves = db.all('SELECT * FROM stock_move WHERE at >= ? AND at < ? ORDER BY id', [startOf(start), startOf(later(end, 1))]);
  let waste = 0n;
  const items = db.all('SELECT * FROM stock_item ORDER BY name COLLATE NOCASE, id').filter((s) => !s.deleted || moves.some((m) => m.stock_id === s.id)).map((s) => {
    const of = (...kinds) => moves.filter((m) => m.stock_id === s.id && kinds.includes(m.kind));
    const wasted = 0 - add(of('Waste'), 'change');
    waste += BigInt(wasted) * BigInt(s.cost ?? 0);
    return {
      id: s.id, name: s.name, unit: s.unit, bought: out(add(of('Purchase'), 'change')), boughtCost: rupees(add(of('Purchase'), 'cost')),
      used: out(0 - add(of('Used', 'Returned'), 'change')), wasted: out(wasted), quantity: out(s.quantity), costPerUnit: orNull(s.cost, rupees),
      value: s.cost === null || s.deleted ? null : rupees(divide(BigInt(Math.max(s.quantity, 0)) * BigInt(s.cost), 1000)),
    };
  });
  const bought = moves.filter((m) => m.kind === 'Purchase');
  const suppliers = [...new Set(bought.map((m) => m.supplier ?? ''))].map((supplier) => {
    const mine = bought.filter((m) => (m.supplier ?? '') === supplier);
    return { supplier, purchases: mine.length, cost: rupees(add(mine, 'cost')) };
  }).sort((a, b) => b.cost - a.cost || a.supplier.localeCompare(b.supplier));
  return { from: start, to: end, purchaseCost: rupees(add(bought, 'cost')), wasteValue: rupees(divide(waste, 1000)), stockValue: items.reduce((sum, i) => sum + paise(i.value ?? 0), 0) / 100, items, suppliers };
}

// ---- recipes, and dishes sold straight from stock: a dish has the one or the other ----
const dishOf = (db, id) => one(db, 'SELECT id, unit FROM item WHERE id = ? AND deleted = 0', [id]) ?? missing();
const recipeRows = (db, id) => db.all('SELECT s.id AS stockItemId, s.name, s.unit, r.quantity FROM recipe_line r JOIN stock_item s ON s.id = r.stock_id WHERE r.item_id = ? ORDER BY s.name COLLATE NOCASE', [id])
  .map((r) => ({ ...r, quantity: out(r.quantity) }));
export const recipe = (db, id) => { dishOf(db, id); return recipeRows(db, id); };
const linkRow = (db, id) => one(db, 'SELECT s.id AS stockItemId, s.name, s.unit FROM stock_link l JOIN stock_item s ON s.id = l.stock_id WHERE l.item_id = ?', [id]);
export const stockLink = (db, id) => { dishOf(db, id); return linkRow(db, id) ?? { stockItemId: null, name: null, unit: null }; };

export function saveRecipe(db, id, body) {
  dishOf(db, id);
  const lines = Array.isArray(body.lines) ? body.lines : [];
  const no = (message) => wrong('lines', message);
  if (lines.length > 30) no('A recipe can have at most 30 stock items.');
  if (lines.length && linkRow(db, id)) no('This item takes from a stock item. Remove that link first.');
  if (new Set(lines.map((l) => l.stockItemId)).size !== lines.length) no('Each stock item can be in the recipe only once.');
  if (lines.some((l) => !(l.quantity > 0 && l.quantity <= 1000))) no('Enter a quantity above 0, up to 1,000, for each stock item.');
  if (lines.some((l) => !itemOf(db, l.stockItemId ?? 0))) no("Choose stock items from this outlet's stock list.");
  db.run('DELETE FROM recipe_line WHERE item_id = ?', [id]);
  lines.forEach((l) => insert(db, 'recipe_line', { item_id: id, stock_id: l.stockItemId, quantity: thousandths(l.quantity) }));
  return recipeRows(db, id);
}

export function saveStockLink(db, id, body) {
  const dish = dishOf(db, id);
  if (body.stockItemId != null) {
    if (recipeRows(db, id).length) wrong('stockItemId', 'This item already has a recipe. Remove the recipe first.');
    const stock = itemOf(db, body.stockItemId) ?? wrong('stockItemId', "Choose a stock item from this outlet's stock list.");
    const unit = { kg: 'kg', litre: 'l' }[dish.unit] ?? 'pcs';
    if (stock.unit !== unit) wrong('stockItemId', `Choose a stock item counted in ${unit}.`);
  }
  db.run('DELETE FROM stock_link WHERE item_id = ?', [id]);
  if (body.stockItemId != null) insert(db, 'stock_link', { item_id: id, stock_id: body.stockItemId });
  return stockLink(db, id);
}

// ---- a sale ----
// An order is finished: its recipes and links are taken, all dishes together, rounded once. A recipe of a dish sold by weight is what 1 kg uses.
export function takeForOrder(db, order, now) {
  const use = new Map();
  db.all(`SELECT u.stock_id, u.quantity * o.quantity * COALESCE(o.grams, 1000) AS amount FROM order_item o
    JOIN (SELECT item_id, stock_id, quantity FROM recipe_line UNION ALL SELECT item_id, stock_id, 1000 FROM stock_link) u ON u.item_id = o.item_id
    WHERE o.order_id = ? ORDER BY o.id`, [order.id]).forEach((u) => use.set(u.stock_id, (use.get(u.stock_id) ?? 0) + u.amount));
  use.forEach((amount, stockId) => {
    const item = itemOf(db, stockId);
    const taken = divide(amount, 1000);
    if (!item || !(amount > 0)) return;
    takeFromBatches(db, stockId, taken);
    write(db, item, { kind: 'Used', change: -taken, note: `Token ${order.token}`, order_id: order.id }, now);
  });
}

// A credit note puts back what the sale took, once.
export function returnForOrder(db, orderId, note, now) {
  const moves = db.all('SELECT * FROM stock_move WHERE order_id = ? ORDER BY id', [orderId]);
  if (moves.some((m) => m.kind === 'Returned')) return;
  [...new Set(moves.map((m) => m.stock_id))].forEach((stockId) => {
    const item = itemOf(db, stockId);
    const amount = 0 - add(moves.filter((m) => m.stock_id === stockId && m.kind === 'Used'), 'change');
    if (item && amount > 0) write(db, item, { kind: 'Returned', change: amount, note: note.slice(0, 100), order_id: orderId }, now);
  });
}
