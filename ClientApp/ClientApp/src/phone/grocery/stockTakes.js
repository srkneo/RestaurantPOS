// OFFA19c: a stock take: count the whole shop or one category by scanning; when it is posted the counts become the stock. A cashier counts without
// seeing the stock on hand. The rules and messages of Modules/Retail/RetailStockTakes.cs.
import { bad, conflict, missing, Refusal, text } from '../refuse.js';
import { change, insert, one } from '../store.js';
import { rupees } from '../money.js';
import { isManager, user } from '../staff.js';
import { byCode, codeOf, isEan, isLoose, settings } from './shelf.js';
import { addMove, checkQuantity, MOST, onHand, worth } from './shelfStock.js';

const [SHOWN, MISSING] = [50, 200];
const takeOf = (db, id) => one(db, 'SELECT * FROM g_take WHERE id = ?', [id]) ?? missing();
function openTake(db, id) {
  const take = takeOf(db, id);
  if (take.status !== 'open') bad(`Stock take ${take.number} ${take.status === 'posted' ? 'is already posted' : 'was cancelled'}. Start a new one to count again.`);
  return take;
}
// More or less than expected, at cost, rounded as the server does.
const differ = (cost, quantity) => Math.sign(quantity) * worth(cost, Math.abs(quantity));
const HAND = 'COALESCE((SELECT SUM(quantity) FROM g_stock s WHERE s.product_id = p.id), 0) AS hand';
const notCounted = (db, take) => db.all(`SELECT p.*, ${HAND} FROM g_product p WHERE p.active = 1 ${take.category === null ? '' : 'AND p.category = ?'} AND NOT EXISTS (SELECT 1 FROM g_take_count c WHERE c.take_id = ? AND c.product_id = p.id) ORDER BY p.name COLLATE NOCASE, p.id`,
  take.category === null ? [take.id] : [take.category, take.id]);
// Each counted product: its total, its scans and the stock before its first scan.
const counted = (db, take) => db.all(`SELECT p.*, SUM(c.quantity) AS total, COUNT(*) AS scans, (SELECT before FROM g_take_count f WHERE f.take_id = c.take_id AND f.product_id = c.product_id ORDER BY f.id LIMIT 1) AS before
  FROM g_take_count c JOIN g_product p ON p.id = c.product_id WHERE c.take_id = ? GROUP BY c.product_id ORDER BY p.name COLLATE NOCASE, p.id`, [take.id]);
const totalOf = (db, take, id) => one(db, 'SELECT COALESCE(SUM(quantity), 0) AS q FROM g_take_count WHERE take_id = ? AND product_id = ?', [take.id, id]).q;

function detail(db, take, keeper = isManager(db)) {
  const lines = counted(db, take).map((p) => {
    const diff = p.total - p.before;
    return { p, diff, value: p.cost === null ? null : differ(p.cost, diff) };
  });
  const sum = (sign) => lines.reduce((all, l) => all + Math.max(0, sign * (l.value ?? 0)), 0);
  const [short, extra] = take.status === 'posted' ? [take.short_value, take.extra_value] : [sum(-1), sum(1)];
  return {
    id: take.id, number: take.number, category: take.category, note: take.note, status: take.status, createdAt: take.at, createdBy: take.who, postedAt: take.posted_at, counted: lines.length,
    notCounted: take.status === 'open' ? notCounted(db, take).length : 0, more: keeper ? lines.filter((l) => l.diff > 0).length : 0, less: keeper ? lines.filter((l) => l.diff < 0).length : 0,
    shortValue: keeper ? rupees(short) : 0, extraValue: keeper ? rupees(extra) : 0, zeroed: take.zeroed,
    lines: lines.map(({ p, diff, value }) => ({
      productId: p.id, name: p.name, localName: p.local_name, unit: p.unit, counted: p.total / 1000, scans: p.scans, before: keeper ? p.before / 1000 : null, difference: keeper ? diff / 1000 : null,
      value: keeper && value !== null ? rupees(value) : null,
    })),
  };
}

export const takes = (db) => db.all('SELECT * FROM g_take ORDER BY number DESC LIMIT ?', [SHOWN]).map((t) => ({
  id: t.id, number: t.number, category: t.category, note: t.note, status: t.status, products: t.products, zeroed: t.zeroed, shortValue: rupees(t.short_value), extraValue: rupees(t.extra_value), createdAt: t.at, postedAt: t.posted_at,
}));
export function currentTake(db) { const take = one(db, "SELECT * FROM g_take WHERE status = 'open'"); return take && detail(db, take); }
export const oneTake = (db, id) => detail(db, takeOf(db, id));
export function missingIn(db, id) {
  const keeper = isManager(db);
  return notCounted(db, takeOf(db, id)).slice(0, MISSING).map((p) => ({ productId: p.id, name: p.name, localName: p.local_name, unit: p.unit, onHand: keeper ? p.hand / 1000 : null }));
}

export function startTake(db, body, now) {
  const open = one(db, "SELECT number FROM g_take WHERE status = 'open'");
  if (open) conflict(`Stock take ${open.number} is still open. Post it or cancel it before starting another.`);
  let category = text(body.category);
  if (category?.length > 60) bad('Use at most 60 characters for the category.');
  const note = text(body.note);
  if (note?.length > 80) bad('Use at most 80 characters for the note.');
  if (category) category = one(db, 'SELECT category FROM g_product WHERE active = 1 AND lower(category) = lower(?) ORDER BY id LIMIT 1', [category])?.category ?? bad(`No product on sale is in the category ${category}.`);
  const id = insert(db, 'g_take', { number: (one(db, 'SELECT MAX(number) AS n FROM g_take').n ?? 0) + 1, category, note, status: 'open', products: 0, zeroed: 0, short_value: 0, extra_value: 0, at: now.toISOString(), who: user(db).name });
  return detail(db, takeOf(db, id));
}

// The product and quantity (in thousandths) of one scan.
function readScan(db, body) {
  const code = text(body.code);
  if (body.productId == null && !code) bad("Scan a barcode, or type the product's code.");
  let p = body.productId != null ? one(db, 'SELECT * FROM g_product WHERE id = ? AND active = 1', [body.productId]) : byCode(db, code);
  let kg = null;
  if (!p && body.productId == null) {
    // The label of a weighing scale (weight labels only) counts the kg printed on it.
    const { scaleLabels, scalePrefix, scaleValue } = settings(db);
    const raw = codeOf(code);
    const [plu, grams] = [Number(raw.slice(2, 7)), Number(raw.slice(7, 12))];
    if (scaleLabels && scaleValue === 'weight' && isEan(raw) && raw.startsWith(scalePrefix) && plu > 0 && grams > 0) {
      p = one(db, "SELECT * FROM g_product WHERE active = 1 AND plu = ? AND unit = 'kg'", [plu]);
      kg = grams / 1000;
    }
  }
  if (!p) throw new Refusal(404, { message: 'No product has this barcode or short code.' });
  const quantity = body.quantity ?? kg ?? (isLoose(p.unit) ? bad(`Type the ${p.unit} of ${p.name} you counted, for example 0.750.`) : 1);
  return { p, quantity: checkQuantity(quantity, p.unit, false) };
}
function mustBeIn(take, p) { if (take.category !== null && p.category !== take.category) bad(`${p.name} is not in ${take.category}, so it is not part of this stock take.`); }
function addCount(db, take, p, quantity) {
  const first = one(db, 'SELECT before FROM g_take_count WHERE take_id = ? AND product_id = ? ORDER BY id LIMIT 1', [take.id, p.id]);
  return insert(db, 'g_take_count', { take_id: take.id, product_id: p.id, quantity, before: first?.before ?? onHand(db, p.id) });
}
const scanDto = (countId, p, added, total) => ({ countId, productId: p.id, name: p.name, unit: p.unit, added: added / 1000, counted: total / 1000 });

export function scan(db, id, body) {
  const take = openTake(db, id);
  const { p, quantity } = readScan(db, body);
  mustBeIn(take, p);
  const total = totalOf(db, take, p.id) + quantity;
  if (total > MOST * 1000) bad("The count can't be more than 1,00,000.");
  return scanDto(addCount(db, take, p, quantity), p, quantity, total);
}
// A typed total replaces what was scanned; 0 means none on the shelf and still saves a row.
export function setCount(db, id, productId, body) {
  const take = openTake(db, id);
  const p = one(db, 'SELECT * FROM g_product WHERE id = ? AND active = 1', [productId]) ?? missing();
  mustBeIn(take, p);
  if (body.counted == null) bad('Type the counted quantity.');
  const total = checkQuantity(body.counted, p.unit, true);
  const had = one(db, 'SELECT id FROM g_take_count WHERE take_id = ? AND product_id = ?', [take.id, p.id]);
  const added = total - totalOf(db, take, p.id);
  return scanDto(added !== 0 || !had ? addCount(db, take, p, added) : 0, p, added, total);
}
export function undoCount(db, id, countId) {
  const take = openTake(db, id);
  const row = one(db, 'SELECT * FROM g_take_count WHERE id = ? AND take_id = ?', [countId, take.id]) ?? missing();
  db.run('DELETE FROM g_take_count WHERE id = ?', [row.id]);
  return scanDto(row.id, one(db, 'SELECT * FROM g_product WHERE id = ?', [row.product_id]), -row.quantity, totalOf(db, take, row.product_id));
}

export function postTake(db, id, body, now) {
  const take = openTake(db, id);
  const lines = counted(db, take);
  if (!lines.length) bad('Count at least one product before posting.');
  const note = `Stock take ${take.number}`;
  let [short, extra, zeroed] = [0, 0, 0];
  const put = (p, quantity, words) => {
    if (quantity === 0) return;
    addMove(db, now, { product_id: p.id, kind: 'count', quantity, note: words });
    const value = p.cost === null ? 0 : differ(p.cost, quantity);
    if (value < 0) short -= value; else extra += value;
  };
  const rest = body.zeroUncounted ? notCounted(db, take).filter((p) => p.hand !== 0) : [];
  lines.forEach((p) => put(p, p.total - p.before, note));
  rest.forEach((p) => { put(p, -p.hand, `${note}, not counted`); zeroed += 1; });
  change(db, 'g_take', id, { status: 'posted', products: lines.length, zeroed, short_value: short, extra_value: extra, posted_at: now.toISOString() });
  return detail(db, takeOf(db, id), true);
}
export function cancelTake(db, id) {
  openTake(db, id);
  change(db, 'g_take', id, { status: 'cancelled' });
  return detail(db, takeOf(db, id), true);
}
