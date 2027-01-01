// OFFA19b: supplier bills bring stock in and set the cost price and the MRP; a line with an expiry date is a batch. A bill typed wrong is cancelled and
// stays in the list. The rules and messages of Modules/Retail (RetailPurchases, RetailPurchaseCancel, RetailBatches).
import { bad, conflict, missing, Refusal, text } from '../refuse.js';
import { change, insert, one } from '../store.js';
import { paise, rupees } from '../money.js';
import { businessDate, isDate } from '../shop.js';
import { user } from '../staff.js';
import { decimals } from './shelf.js';
import { addMove, checkQuantity, onHand, PICK, REASONS, worth } from './shelfStock.js';

const DAY = 86400000;
const DUPLICATE = "This supplier's bill is already entered. Open it from the purchase list.";
export const dayText = (day) => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep');
const addYears = (day, years) => { const d = new Date(day); const month = d.getUTCMonth(); d.setUTCFullYear(d.getUTCFullYear() + years); if (d.getUTCMonth() !== month) d.setUTCDate(0); return d.toISOString().slice(0, 10); };
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const count = (thousandths) => String(thousandths / 1000);

// The message for a batch number and expiry date, or null.
function checkBatch(batchNo, expiry, from) {
  const no = text(batchNo);
  if (no?.length > 40) return 'keep the batch number to 40 letters.';
  if (no && !expiry) return `type the expiry date of batch ${no}.`;
  if (!expiry) return null;
  if (!isDate(expiry)) bad('Use dates like 2026-12-15.');
  if (expiry < from) return `the expiry date ${dayText(expiry)} is before ${dayText(from)}. Check the pack.`;
  return expiry > addYears(from, 10) ? `the expiry date ${dayText(expiry)} is more than 10 years away. Check the pack.` : null;
}
function checkPrice(price, what, required) {
  if (price == null) return required ? `type the ${what}.` : null;
  if (!(price > 0 && price <= 1000000)) return `the ${what} must be more than 0, up to 10,00,000.`;
  return decimals(price, 2) ? null : `use at most 2 decimals in the ${what}.`;
}

const purchaseOf = (db, id) => one(db, 'SELECT * FROM g_purchase WHERE id = ?', [id]);
export function purchase(db, id) {
  const p = purchaseOf(db, id) ?? missing();
  const lines = db.all('SELECT l.*, g.name, g.unit FROM g_purchase_line l JOIN g_product g ON g.id = l.product_id WHERE l.purchase_id = ? ORDER BY l.id', [id]).map((l) => ({
    productId: l.product_id, name: l.name, unit: l.unit, quantity: l.quantity / 1000, costPrice: rupees(l.cost), mrp: l.mrp === null ? null : rupees(l.mrp), lineTotal: rupees(l.total), batchNo: l.batch, expiryDate: l.expiry,
  }));
  return { id, supplier: p.supplier, billNo: p.bill_no, billDate: `${p.bill_date}T00:00:00Z`, note: p.note, total: rupees(p.total), createdAt: p.at, createdBy: p.who, lines, orderId: p.order_id, cancelReason: p.reason, cancelledBy: p.cancelled_by };
}
export function purchases(db, { q }) {
  const words = text(q)?.toLowerCase();
  return db.all(`SELECT p.*, (SELECT COUNT(*) FROM g_purchase_line l WHERE l.purchase_id = p.id) AS n FROM g_purchase p ${words ? 'WHERE instr(supplier_key, ?) > 0 OR instr(lower(bill_no), ?) > 0' : ''} ORDER BY bill_date DESC, id DESC LIMIT 100`, words ? [words, words] : [])
    .map((p) => ({ id: p.id, supplier: p.supplier, billNo: p.bill_no, billDate: `${p.bill_date}T00:00:00Z`, lineCount: p.n, total: rupees(p.total), createdAt: p.at, createdBy: p.who, cancelled: p.cancelled_at !== null }));
}

// Also for a delivery against a purchase order (orderId).
export function addPurchase(db, body, now, orderId = null) {
  const supplier = text(body.supplier) ?? bad("Type the supplier's name.");
  if (supplier.length > 100) bad("Keep the supplier's name to 100 letters.");
  const billNo = text(body.billNo) ?? bad("Type the supplier's bill number.");
  if (billNo.length > 40) bad('Keep the bill number to 40 letters.');
  const note = text(body.note);
  if (note?.length > 200) bad('Keep the note to 200 letters.');
  const billDate = body.billDate ? String(body.billDate).slice(0, 10) : now.toISOString().slice(0, 10);
  if (!isDate(billDate)) bad('Use dates like 2026-12-15.');
  if (billDate > new Date(now.getTime() + DAY).toISOString().slice(0, 10)) bad("The bill date can't be in the future.");
  const wanted = Array.isArray(body.lines) ? body.lines : [];
  if (!wanted.length) bad('Add at least one product.');
  if (wanted.length > 200) bad('A purchase can have at most 200 lines. Split the bill in two.');
  const seen = new Set();
  const lines = wanted.map((line, i) => {
    const no = (message) => bad(`Line ${i + 1}: ${message}`);
    const p = one(db, 'SELECT * FROM g_product WHERE id = ? AND active = 1', [line.productId ?? 0]) ?? no('this product is not in your list.');
    if (seen.has(p.id)) no('this product is already on the bill. Change the quantity on its first line.');
    seen.add(p.id);
    if (line.quantity == null) no('type the quantity.');
    let quantity;
    try { quantity = checkQuantity(line.quantity, p.unit, false); } catch (e) { if (e instanceof Refusal) no(e.body.message); throw e; }
    const wrong = checkPrice(line.costPrice, 'cost price', true) ?? checkPrice(line.mrp, 'MRP', false);
    if (wrong) no(wrong);
    const [cost, mrp] = [paise(line.costPrice), line.mrp == null ? null : paise(line.mrp)];
    if (cost > (mrp ?? p.mrp)) no('the cost price is more than the MRP. Check the bill.');
    const batch = checkBatch(line.batchNo, line.expiryDate, billDate);
    if (batch) no(batch);
    return { p, quantity, cost, mrp, batch: text(line.batchNo), expiry: line.expiryDate || null, total: worth(cost, quantity) };
  });
  const key = supplier.toLowerCase();
  if (one(db, 'SELECT id FROM g_purchase WHERE supplier_key = ? AND upper(bill_no) = ? AND cancelled_at IS NULL', [key, billNo.toUpperCase()])) conflict(DUPLICATE);
  const id = insert(db, 'g_purchase', { supplier, supplier_key: key, bill_no: billNo, bill_date: billDate, note, total: lines.reduce((sum, l) => sum + l.total, 0), order_id: orderId, at: now.toISOString(), who: user(db).name });
  lines.forEach(({ p, quantity, cost, mrp, batch, expiry, total }) => {
    insert(db, 'g_purchase_line', { purchase_id: id, product_id: p.id, quantity, cost, mrp, total, batch, expiry });
    if (expiry) insert(db, 'g_batch', { product_id: p.id, batch, expiry, quantity, written_off: 0, purchase_id: id, at: now.toISOString() });
    addMove(db, now, { product_id: p.id, kind: 'purchase', quantity, purchase_id: id });
    change(db, 'g_product', p.id, { cost, ...(mrp !== null && { mrp, price: Math.min(p.price, mrp) }) });
  });
  return purchase(db, id);
}

export function cancelPurchase(db, id, body, now) {
  const reason = text(body.reason) ?? bad('Write why the bill is cancelled.');
  if (reason.length > 80) bad('Keep the reason to 80 letters.');
  const bill = purchaseOf(db, id);
  if (!bill) throw new Refusal(404, { message: 'This bill was not found.' });
  if (bill.cancelled_at) conflict('This bill is cancelled already.');
  if (bill.order_id !== null) bad("This bill came in on a purchase order, so it can't be cancelled here. Put the stock right with a stock count.");
  change(db, 'g_purchase', id, { cancelled_at: now.toISOString(), cancelled_by: user(db).name, reason });
  db.all('SELECT product_id, SUM(quantity) AS q FROM g_stock WHERE purchase_id = ? GROUP BY product_id', [id]).forEach(({ product_id: product, q }) => {
    addMove(db, now, { product_id: product, kind: 'purchase', quantity: -q, purchase_id: id, note: `Cancelled: ${reason}`.slice(0, 80) });
  });
  db.run('UPDATE g_batch SET quantity = written_off WHERE purchase_id = ?', [id]);
  // The cost price of the bill before comes back, unless somebody typed another one since.
  db.all('SELECT l.product_id, l.cost, p.cost AS now FROM g_purchase_line l JOIN g_product p ON p.id = l.product_id WHERE l.purchase_id = ?', [id]).filter((l) => l.now === l.cost).forEach((l) => {
    const before = one(db, 'SELECT l.cost FROM g_purchase_line l JOIN g_purchase p ON p.id = l.purchase_id WHERE l.product_id = ? AND p.id <> ? AND p.cancelled_at IS NULL ORDER BY l.id DESC LIMIT 1', [l.product_id, id]);
    if (before) change(db, 'g_product', l.product_id, { cost: before.cost });
  });
  return purchase(db, id);
}

// Batches. A sale does not pick one: the oldest expiry is sold first, so what is on hand fills the batches from the newest expiry back.
function batchRows(db, today, days, productId = null) {
  const all = db.all(`SELECT b.*, p.name, p.unit, p.cost, s.supplier FROM g_batch b JOIN g_product p ON p.id = b.product_id LEFT JOIN g_purchase s ON s.id = b.purchase_id ${productId ? 'WHERE b.product_id = ?' : ''} ORDER BY b.expiry DESC, b.id DESC`, productId ? [productId] : []);
  const rest = new Map();
  const rows = all.map((b) => {
    if (!rest.has(b.product_id)) rest.set(b.product_id, Math.max(onHand(db, b.product_id), 0));
    const left = Math.min(Math.max(b.quantity - b.written_off, 0), rest.get(b.product_id));
    rest.set(b.product_id, rest.get(b.product_id) - left);
    const daysLeft = daysBetween(today, b.expiry);
    return { b, left, daysLeft, status: daysLeft < 0 ? 'expired' : daysLeft <= days ? 'soon' : 'ok', value: b.cost === null ? 0 : worth(b.cost, left) };
  }).sort((x, y) => (x.b.expiry < y.b.expiry ? -1 : x.b.expiry > y.b.expiry ? 1 : x.b.name.localeCompare(y.b.name, 'en') || x.b.id - y.b.id));
  return { rows, rest };
}
const batchDto = ({ b, left, daysLeft, status, value }) => ({
  id: b.id, productId: b.product_id, name: b.name, unit: b.unit, batchNo: b.batch, expiryDate: b.expiry, daysLeft, status, received: b.quantity / 1000, writtenOff: b.written_off / 1000, left: left / 1000, value: rupees(value),
  supplier: b.supplier, createdAt: b.at,
});
const SOON = 30;

export function expiry(db, { days, all, q }, now) {
  const within = days === undefined ? SOON : Number(days);
  if (!(within >= 0 && within <= 365)) bad('Pick 0 to 365 days.');
  const today = businessDate(db, now);
  const words = text(q)?.toLowerCase();
  const rows = batchRows(db, today, within).rows.filter((r) => r.left > 0 && (all === 'true' || r.status !== 'ok') && (!words || r.b.name.toLowerCase().includes(words) || r.b.batch?.toLowerCase().includes(words)));
  const of = (status) => rows.filter((r) => r.status === status);
  const value = (list) => rupees(list.reduce((sum, r) => sum + r.value, 0));
  return { today, days: within, expired: of('expired').length, expiredValue: value(of('expired')), soon: of('soon').length, soonValue: value(of('soon')), batches: rows.map(batchDto) };
}
export function batchesOf(db, id, now) {
  const p = one(db, 'SELECT * FROM g_product WHERE id = ?', [id]) ?? missing();
  const { rows, rest } = batchRows(db, businessDate(db, now), SOON, id);
  const hand = onHand(db, id);
  return { productId: id, name: p.name, unit: p.unit, onHand: hand / 1000, notInBatch: (rest.get(id) ?? Math.max(hand, 0)) / 1000, batches: rows.map(batchDto) };
}
export function addBatch(db, body, now) {
  const p = one(db, 'SELECT * FROM g_product WHERE id = ? AND active = 1', [body.productId ?? 0]);
  if (!p) throw new Refusal(404, { message: 'This product is not in your list.' });
  if (!body.expiryDate) bad('Type the expiry date.');
  const today = businessDate(db, now);
  const wrong = checkBatch(body.batchNo, body.expiryDate, addYears(today, -1));
  if (wrong) bad(wrong[0].toUpperCase() + wrong.slice(1));
  if (body.quantity == null) bad('Type the quantity in this batch.');
  const quantity = checkQuantity(body.quantity, p.unit, false);
  const free = batchRows(db, today, SOON, p.id).rest.get(p.id) ?? Math.max(onHand(db, p.id), 0);
  if (quantity > free) bad(`Only ${count(free)} of ${p.name} are not in a batch yet. Enter new stock with its supplier bill.`);
  const id = insert(db, 'g_batch', { product_id: p.id, batch: text(body.batchNo), expiry: body.expiryDate, quantity, written_off: 0, at: now.toISOString() });
  return batchDto(batchRows(db, today, SOON, p.id).rows.find((r) => r.b.id === id));
}
export function writeOff(db, id, body, now) {
  const batch = one(db, 'SELECT * FROM g_batch WHERE id = ?', [id]) ?? missing();
  const today = businessDate(db, now);
  const find = () => batchRows(db, today, SOON, batch.product_id).rows.find((r) => r.b.id === id);
  const row = find();
  if (row.left <= 0) bad('Nothing is left of this batch. The newer stock was sold or counted after it.');
  const quantity = checkQuantity(body.quantity ?? row.left / 1000, row.b.unit, false);
  if (quantity > row.left) bad(`Only ${count(row.left)} ${row.b.unit} are left in this batch.`);
  const reason = text(body.reason)?.toLowerCase() ?? (row.status === 'expired' ? 'expired' : 'damaged');
  if (!REASONS.includes(reason)) bad(PICK);
  const note = text(body.note) ?? `${batch.batch ? `Batch ${batch.batch}, expiry` : 'Expiry'} ${dayText(batch.expiry)}`;
  change(db, 'g_batch', id, { written_off: batch.written_off + quantity });
  addMove(db, now, { product_id: batch.product_id, kind: 'damage', quantity: -quantity, reason, note: note.slice(0, 80), cost_value: row.b.cost === null ? null : worth(row.b.cost, quantity) });
  return batchDto(find());
}
export function removeBatch(db, id) {
  const batch = one(db, 'SELECT * FROM g_batch WHERE id = ?', [id]) ?? missing();
  if (batch.purchase_id !== null) bad('This batch came on a supplier bill, so it stays. Write it off if it is not in the shop.');
  if (batch.written_off > 0) bad('Part of this batch was written off, so it stays.');
  db.run('DELETE FROM g_batch WHERE id = ?', [id]);
}
