// OFFA19c: purchase orders: a draft, sent as text on WhatsApp or SMS, and the goods that come in against it as supplier bills. The rules and messages of
// Modules/Retail/RetailPurchaseOrders.cs.
import { bad, missing, Refusal, text } from '../refuse.js';
import { change, insert, one } from '../store.js';
import { paise, rupees } from '../money.js';
import { isDate } from '../shop.js';
import { user } from '../staff.js';
import { decimals, isLoose } from './shelf.js';
import { checkQuantity, MOST, worth } from './shelfStock.js';
import { addPurchase, dayText } from './supplierBills.js';

const OPEN = "('draft', 'sent', 'part')";
const isOpen = (o) => ['draft', 'sent', 'part'].includes(o.status);
const orderOf = (db, id) => one(db, 'SELECT * FROM g_order WHERE id = ?', [id]) ?? missing();
const linesOf = (db, id) => db.all('SELECT l.*, p.name, p.unit, p.mrp FROM g_order_line l JOIN g_product p ON p.id = l.product_id WHERE l.order_id = ? ORDER BY l.id', [id]);

function mobile(value) {
  const digits = String(value).replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
const wordsOf = (o, lines) => [`Purchase order PO-${o.number}`, `To: ${o.supplier}`, ...(o.expected ? [`Please deliver by ${dayText(o.expected)}`] : []),
  ...lines.map((l, i) => `${i + 1}. ${l.name}: ${l.quantity / 1000} ${l.unit}`), ...(o.note ? [`Note: ${o.note}`] : [])].join('\n');

function detail(db, id) {
  const o = orderOf(db, id);
  const lines = linesOf(db, id);
  const deliveries = db.all('SELECT id, bill_no, bill_date, total FROM g_purchase WHERE order_id = ? ORDER BY id', [id]).map((p) => ({ id: p.id, billNo: p.bill_no, billDate: `${p.bill_date}T00:00:00Z`, total: rupees(p.total) }));
  return {
    id, number: o.number, supplier: o.supplier, supplierPhone: o.phone, expectedOn: o.expected, note: o.note, status: o.status, total: rupees(o.total), createdAt: o.at, createdBy: o.who, sentAt: o.sent_at, closedAt: o.closed_at,
    lines: lines.map((l) => ({ productId: l.product_id, name: l.name, unit: l.unit, quantity: l.quantity / 1000, costPrice: l.cost === null ? null : rupees(l.cost), received: l.received / 1000, left: Math.max(0, l.quantity - l.received) / 1000, mrp: rupees(l.mrp) })),
    deliveries, text: wordsOf(o, lines),
  };
}
export const order = detail;
export function orderList(db, { status }) {
  const wanted = text(status)?.toLowerCase() ?? 'open';
  const where = { open: `WHERE status IN ${OPEN}`, all: '' }[wanted] ?? 'WHERE status = ?';
  return db.all(`SELECT o.*, (SELECT COUNT(*) FROM g_order_line l WHERE l.order_id = o.id) AS n FROM g_order o ${where} ORDER BY number DESC LIMIT 100`, where.includes('?') ? [wanted] : [])
    .map((o) => ({ id: o.id, number: o.number, supplier: o.supplier, status: o.status, expectedOn: o.expected, lineCount: o.n, total: rupees(o.total), createdAt: o.at, sentAt: o.sent_at }));
}

// Products at or under their reorder level, less what is on open orders: the shelf is filled to twice the level.
export function suggest(db, { supplier }) {
  const key = text(supplier)?.toLowerCase();
  return db.all(`SELECT p.*, COALESCE((SELECT SUM(quantity) FROM g_stock s WHERE s.product_id = p.id), 0) AS hand,
      COALESCE((SELECT SUM(MAX(0, l.quantity - l.received)) FROM g_order_line l JOIN g_order o ON o.id = l.order_id WHERE l.product_id = p.id AND o.status IN ${OPEN}), 0) AS coming,
      (SELECT b.supplier_key FROM g_purchase_line l JOIN g_purchase b ON b.id = l.purchase_id WHERE l.product_id = p.id AND b.cancelled_at IS NULL ORDER BY b.id DESC LIMIT 1) AS last
    FROM g_product p WHERE p.active = 1 AND p.reorder IS NOT NULL ORDER BY p.name COLLATE NOCASE, p.id`)
    .filter((p) => p.hand <= p.reorder && (!key || p.last === key)).map((p) => {
      const need = p.reorder * 2 - p.hand - p.coming;
      return { p, need: Math.min(isLoose(p.unit) ? need : Math.ceil(need / 1000) * 1000, MOST * 1000) };
    }).filter(({ need }) => need > 0)
    .map(({ p, need }) => ({ productId: p.id, name: p.name, unit: p.unit, onHand: p.hand / 1000, reorderLevel: p.reorder / 1000, onOrder: p.coming / 1000, quantity: need / 1000, costPrice: p.cost === null ? null : rupees(p.cost) }));
}

export function saveOrder(db, body, now, id = null) {
  if (id !== null && orderOf(db, id).status !== 'draft') bad('Only a draft order can be changed. Close this one and make a new order for anything more.');
  const supplier = text(body.supplier) ?? bad("Type the supplier's name.");
  if (supplier.length > 100) bad("Keep the supplier's name to 100 letters.");
  const phone = text(body.supplierPhone) ? mobile(body.supplierPhone) ?? bad("Type the supplier's 10-digit mobile number, or leave it empty.") : null;
  const expected = body.expectedOn || null;
  if (expected && !isDate(expected)) bad('Use dates like 2026-12-15.');
  if (expected && expected < new Date(now.getTime() - 86400000).toISOString().slice(0, 10)) bad("The delivery date can't be in the past.");
  const note = text(body.note);
  if (note?.length > 200) bad('Keep the note to 200 letters.');
  const wanted = Array.isArray(body.lines) ? body.lines : [];
  if (!wanted.length) bad('Add at least one product.');
  if (wanted.length > 200) bad('An order can have at most 200 lines. Split it in two.');
  const seen = new Set();
  const lines = wanted.map((line, i) => {
    const no = (message) => bad(`Line ${i + 1}: ${message}`);
    const p = one(db, 'SELECT * FROM g_product WHERE id = ? AND active = 1', [line.productId ?? 0]) ?? no('this product is not in your list.');
    if (seen.has(p.id)) no('this product is already on the order. Change the quantity on its first line.');
    seen.add(p.id);
    if (line.quantity == null) no('type the quantity.');
    let quantity;
    try { quantity = checkQuantity(line.quantity, p.unit, false); } catch (e) { if (e instanceof Refusal) no(e.body.message); throw e; }
    if (line.costPrice != null && !(line.costPrice > 0 && line.costPrice <= 1000000)) no('the cost price must be more than 0, up to 10,00,000.');
    if (line.costPrice != null && !decimals(line.costPrice, 2)) no('use at most 2 decimals in the cost price.');
    return { product_id: p.id, quantity, cost: line.costPrice == null ? null : paise(line.costPrice), received: 0 };
  });
  const row = { supplier, phone, expected, note, total: lines.reduce((sum, l) => sum + (l.cost === null ? 0 : worth(l.cost, l.quantity)), 0) };
  let saved = id;
  if (id === null) saved = insert(db, 'g_order', { number: (one(db, 'SELECT MAX(number) AS n FROM g_order').n ?? 0) + 1, status: 'draft', at: now.toISOString(), who: user(db).name, ...row });
  else { change(db, 'g_order', id, row); db.run('DELETE FROM g_order_line WHERE order_id = ?', [id]); }
  lines.forEach((l) => insert(db, 'g_order_line', { order_id: saved, ...l }));
  return detail(db, saved);
}

export function sendOrder(db, id, now) {
  const o = orderOf(db, id);
  if (!isOpen(o)) bad("This order is closed, so it can't be sent again.");
  if (o.status === 'draft') change(db, 'g_order', id, { status: 'sent', sent_at: now.toISOString() });
  return detail(db, id);
}
export function receive(db, id, body, now) {
  const o = orderOf(db, id);
  if (!isOpen(o)) bad('This order is closed. Enter more goods as a new supplier bill.');
  const mine = linesOf(db, id);
  const came = Array.isArray(body.lines) ? body.lines : [];
  came.forEach((l, i) => { if (!mine.some((m) => m.product_id === l.productId)) bad(`Line ${i + 1}: this product is not on the order. Enter it as a separate supplier bill.`); });
  const bill = addPurchase(db, { supplier: o.supplier, billNo: body.billNo, billDate: body.billDate, note: body.note, lines: came }, now, id);
  bill.lines.forEach((l) => { const line = mine.find((m) => m.product_id === l.productId); change(db, 'g_order_line', line.id, { received: line.received + Math.round(l.quantity * 1000) }); });
  const done = linesOf(db, id).every((l) => l.received >= l.quantity);
  change(db, 'g_order', id, { status: done ? 'received' : 'part', sent_at: o.sent_at ?? now.toISOString(), closed_at: done ? now.toISOString() : null });
  return bill;
}
// Nothing more is coming.
export function closeOrder(db, id, now) {
  if (!isOpen(orderOf(db, id))) bad('This order is already closed.');
  change(db, 'g_order', id, { status: linesOf(db, id).some((l) => l.received > 0) ? 'closed' : 'cancelled', closed_at: now.toISOString() });
  return detail(db, id);
}
