// OFFA19a: bills of the grocery counter: prices with GST in them, the discount shared over the lines, rounded to the rupee, paid in cash, by UPI and on
// khata, or held for later. The rules and messages of Modules/Retail (RetailPricing, RetailSales, RetailBillNumbers, RetailVoids, RetailPaymentFix).
import { bad, conflict, missing, Refusal } from '../refuse.js';
import { change, insert, note, one } from '../store.js';
import { divide, paise, rupees } from '../money.js';
import { billing, businessDate } from '../shop.js';
import { stopIfMoved } from '../backup.js';
import { approver, isManager, user } from '../staff.js';
import { isLoose, decimals, money, offersOn, pricesFor, savingOf, settings, thousandths } from './shelf.js';
import { openShift } from './drawer.js';
import { checkBill, putBill } from './creditBook.js';

const MOST_LINES = 300;
const MOST_HELD = 20;
const notFound = (message) => { throw new Refusal(404, { message }); };

function readLines(db, body, now) {
  const lines = Array.isArray(body.lines) ? body.lines : [];
  if (!lines.length) bad('Scan at least one product.');
  if (lines.length > MOST_LINES) bad(`A bill can have at most ${MOST_LINES} lines.`);
  const rule = pricesFor(db, now);
  const items = lines.map(({ productId, quantity }) => {
    const p = one(db, 'SELECT * FROM g_product WHERE id = ? AND active = 1', [productId ?? 0]) ?? bad('A product on this bill is no longer on sale. Remove it and scan again.');
    if (!(quantity > 0 && quantity <= 9999)) bad(`Enter a quantity of ${p.name} between 0 and 9999.`);
    if (!isLoose(p.unit) && !Number.isInteger(quantity)) bad(`${p.name} is sold by the ${p.unit}, so its quantity must be a whole number.`);
    if (!decimals(quantity, 3)) bad(`The quantity of ${p.name} can have at most 3 decimals.`);
    return { p, quantity: thousandths(quantity), price: rule(p)?.price ?? p.price };
  });
  const discount = body.discountId == null ? null : one(db, 'SELECT * FROM g_discount WHERE id = ? AND active = 1', [body.discountId]) ?? bad('This discount is not available. Ask the owner.');
  return { items, discount };
}

// Rounding up never makes the bill more than the MRP of everything.
function roundBill(payable, mrp) {
  const rounded = divide(payable, 100) * 100;
  return rounded > payable && rounded > mrp ? Math.floor(payable / 100) * 100 : rounded;
}
const times = (price, quantity) => divide(price * quantity, 1000);

// What the bill comes to: { sale, lines } with the columns of g_sale and g_sale_line.
function price(db, { items, discount }) {
  const offers = offersOn(db);
  const savings = items.map(({ p, price: each, quantity }) => savingOf(offers.get(p.id), each, quantity));
  const totals = items.map(({ price: each, quantity }, i) => times(each, quantity) - savings[i]);
  const gross = totals.reduce((a, b) => a + b, 0);
  const off = discount && gross > 0 ? Math.min(divide(gross * discount.percent, 10000), discount.most ?? Infinity) : 0;
  let left = off;
  const lines = items.map(({ p, price: each, quantity }, i) => {
    const share = gross <= 0 ? 0 : i === items.length - 1 ? left : divide(BigInt(off) * BigInt(totals[i]), gross);
    left -= share;
    const net = totals[i] - share;
    const taxable = divide(net * 10000, 10000 + p.rate);
    return {
      product_id: p.id, name: p.name, local_name: p.local_name, hsn: p.hsn, rate: p.rate, unit: p.unit, quantity, mrp: p.mrp, price: each, total: totals[i],
      offer: savings[i] > 0 ? offers.get(p.id).name : null, offer_saving: savings[i], taxable, tax: net - taxable,
    };
  });
  const mrpTotal = lines.reduce((sum, l) => sum + times(l.mrp, l.quantity), 0);
  const bill = roundBill(gross - off, mrpTotal);
  return { lines, sale: { mrp_total: mrpTotal, gross, discount_name: off > 0 ? discount.name : null, discount_id: discount?.id ?? null, discount: off, round_off: bill - gross + off, total: bill, saving: Math.max(0, mrpTotal - bill) } };
}

function hsnRows(lines) {
  const rows = new Map();
  lines.forEach((l) => { const key = `${l.rate}|${l.hsn ?? ''}`; const r = rows.get(key) ?? { hsn: l.hsn ?? '', rate: l.rate, taxable: 0, tax: 0 }; r.taxable += l.taxable; r.tax += l.tax; rows.set(key, r); });
  return [...rows.values()].sort((a, b) => a.rate - b.rate || (a.hsn < b.hsn ? -1 : 1))
    .map((r) => { const cgst = divide(r.tax, 2); return { hsn: r.hsn, gstRate: r.rate / 100, taxable: rupees(r.taxable), cgst: rupees(cgst), sgst: rupees(r.tax - cgst) }; });
}
const dto = (s, lines) => ({
  id: s.id ?? null, number: s.number ?? null, status: s.status ?? 'held', holdName: s.hold_name ?? null,
  lines: lines.map((l) => ({
    productId: l.product_id, name: l.name, localName: l.local_name, hsn: l.hsn, gstRate: l.rate / 100, unit: l.unit, quantity: l.quantity / 1000, mrp: rupees(l.mrp), price: rupees(l.price), total: rupees(l.total),
    saving: rupees(Math.max(0, times(l.mrp, l.quantity) - l.total)), offerName: l.offer, offerSaving: rupees(l.offer_saving),
  })),
  mrpTotal: rupees(s.mrp_total), gross: rupees(s.gross), discountName: s.discount_name, discount: rupees(s.discount), roundOff: rupees(s.round_off), total: rupees(s.total), saving: rupees(s.saving), hsn: hsnRows(lines),
  cash: rupees(s.cash ?? 0), upi: rupees(s.upi ?? 0), change: rupees(s.change ?? 0), paidAt: s.paid_at ?? null, khata: rupees(s.khata ?? 0), customerId: s.customer_id ?? null, discountId: s.discount_id ?? null,
  billNo: s.bill_no ?? null, year: s.year ?? null,
});
const linesOf = (db, id) => db.all('SELECT * FROM g_sale_line WHERE sale_id = ? ORDER BY id', [id]);
export const saleOf = (db, id) => one(db, 'SELECT * FROM g_sale WHERE id = ?', [id]);
export const sale = (db, id) => dto(saleOf(db, id) ?? missing(), linesOf(db, id));

export function quote(db, body, now) {
  const { sale: s, lines } = price(db, readLines(db, body, now));
  return dto(s, lines);
}
export const held = (db) => db.all("SELECT s.*, (SELECT COUNT(*) FROM g_sale_line l WHERE l.sale_id = s.id) AS n FROM g_sale s WHERE status = 'held' ORDER BY created_at, id")
  .map((s) => ({ id: s.id, holdName: s.hold_name, lines: s.n, total: rupees(s.total), createdAt: s.created_at }));

function holdName(db, typed, now) {
  const others = db.all("SELECT hold_name FROM g_sale WHERE status = 'held' AND id <> ?", [now?.id ?? 0]).map((s) => s.hold_name.trim().toLowerCase());
  if (others.length >= MOST_HELD) bad(`At most ${MOST_HELD} bills can be held. Pay or remove one first.`);
  const inUse = (name) => others.includes(name.toLowerCase());
  const name = String(typed ?? '').trim().slice(0, 40).trimEnd();
  if (name) return inUse(name) ? bad(`Another held bill is already called ${name}. Pick another name.`) : name;
  if (now?.hold_name && !inUse(now.hold_name)) return now.hold_name;
  let next = others.length + 1;
  while (inUse(`Held bill ${next}`)) next += 1;
  return `Held bill ${next}`;
}

// 1, 2, 3 ... from 1 April on, as INV/26-27/5.
export function yearOf(db, now) {
  const [y, m] = businessDate(db, now).split('-').map(Number);
  return m >= 4 ? y : y - 1;
}
export const yearText = (year) => `${String(year % 100).padStart(2, '0')}-${String((year + 1) % 100).padStart(2, '0')}`;
function numbered(db, now) {
  const year = yearOf(db, now);
  const number = (one(db, 'SELECT MAX(number) AS n FROM g_sale WHERE year = ?', [year]).n ?? 0) + 1;
  return { year, number, bill_no: `${(billing(db).billPrefix || 'INV').trim().toUpperCase()}/${yearText(year)}/${number}` };
}

function payment(db, body, bill) {
  const [cash, upi, khata] = [body.cash, body.upi, body.khata].map((v) => paise(v ?? 0));
  if (cash < 0 || upi < 0 || khata < 0) bad('Amounts cannot be below 0.');
  if (upi > bill) bad('The UPI amount cannot be more than the bill.');
  const customer = khata > 0 ? checkBill(db, body.customerId, body.khata, khata, bill - upi) : null;
  const paid = cash + upi + khata;
  if (paid < bill) bad(`₹${money(bill - paid)} more is needed to pay this bill.`);
  if (khata > 0 && paid > bill) bad(`Part of this bill is on khata, so there is no change: take at most ₹${money(Math.max(0, bill - upi - khata))} in cash.`);
  return { cash, upi, khata, customer_id: customer, change: paid - bill };
}

export function saveSale(db, body, now) {
  stopIfMoved(db);
  const { sale: s, lines } = price(db, readLines(db, body, now));
  const old = body.heldSaleId == null ? null : saleOf(db, body.heldSaleId) ?? notFound('This held bill was not found.');
  if (old && old.status !== 'held') conflict('This held bill is already paid.');
  let row;
  if (body.hold === true) row = { ...s, status: 'held', hold_name: holdName(db, body.holdName, old), cash: 0, upi: 0, change: 0, khata: 0 };
  else {
    const shift = openShift(db);
    if (!shift && settings(db).shiftsRequired) bad('Open your shift before taking payment.');
    const me = user(db);
    row = { ...s, status: 'paid', ...payment(db, body, s.total), paid_at: now.toISOString(), day: businessDate(db, now), shift_id: shift?.id ?? null, person: me.id, who: me.name, ...numbered(db, now) };
  }
  const id = old?.id ?? insert(db, 'g_sale', { ...row, created_at: now.toISOString() });
  if (old) { change(db, 'g_sale', id, row); db.run('DELETE FROM g_sale_line WHERE sale_id = ?', [id]); }
  lines.forEach((l) => insert(db, 'g_sale_line', { sale_id: id, ...l }));
  if (row.status === 'paid') {
    lines.forEach((l) => insert(db, 'g_stock', { product_id: l.product_id, kind: 'sale', quantity: -l.quantity, sale_id: id, at: now.toISOString(), who: user(db).name }));
    if (row.khata > 0) putBill(db, row.customer_id, id, row.khata, now);
  }
  return sale(db, id);
}

// What was taken off a bill before it was paid is written down. A cashier needs the PIN of a manager when the owner asks for it.
const allowed = (db, body, now) => (settings(db).voidPinRequired ? approver(db, body, now) : isManager(db) ? user(db).name : null);
function record(db, now, row) {
  const me = user(db);
  return insert(db, 'g_void', { quantity: 0, ...row, person: me.id, who: me.name, shift_id: openShift(db)?.id ?? null, at: now.toISOString() });
}
export const voidDto = (v) => ({ id: v.id, kind: v.kind, name: v.name, quantity: v.quantity / 1000, amount: rupees(v.amount), lines: v.lines, reason: v.reason, userName: v.who, approvedBy: v.approved_by, createdAt: v.at });

export function removeHeld(db, id, body, now) {
  const s = saleOf(db, id) ?? missing();
  if (s.status !== 'held') conflict('A paid bill cannot be removed.');
  const by = allowed(db, body, now);
  record(db, now, { kind: 'held', name: s.hold_name, amount: s.total, lines: linesOf(db, id).length, approved_by: by, sale_id: id });
  db.run('DELETE FROM g_sale_line WHERE sale_id = ?', [id]);
  db.run('DELETE FROM g_sale WHERE id = ?', [id]);
}

export function takeOff(db, body, now) {
  const line = body.kind === 'line';
  if (!line && body.kind !== 'bill') bad('Say what was removed: one item or the whole bill.');
  if (!(body.amount >= 0 && body.amount <= 1000000) || body.amount === null) bad('Send the amount of what was removed (₹0 to ₹10,00,000).');
  if (!decimals(body.amount, 2)) bad('Use at most 2 decimals in the amount.');
  if (body.reason?.length > 100) bad('Keep the reason to 100 letters.');
  if (line && body.productId == null) bad('Say which item was taken off.');
  if (line && !(body.quantity > 0 && body.quantity <= 9999)) bad('Send the quantity taken off (more than 0, at most 9999).');
  if (!line && !(Number.isInteger(body.lines) && body.lines >= 1 && body.lines <= 500)) bad('Send how many items the bill had (1 to 500).');
  const p = line ? one(db, 'SELECT name FROM g_product WHERE id = ?', [body.productId]) ?? notFound('This item was not found.') : null;
  const by = allowed(db, body, now);
  const id = record(db, now, { kind: body.kind, name: p?.name ?? null, quantity: line ? thousandths(body.quantity) : 0, amount: paise(body.amount), lines: line ? 1 : body.lines, reason: String(body.reason ?? '').trim() || null, approved_by: by, product_id: line ? body.productId : null });
  return voidDto(one(db, 'SELECT * FROM g_void WHERE id = ?', [id]));
}

// Cash instead of UPI, or the other way round, on a bill of today while its shift is open.
export function changePayment(db, id, body, now) {
  const s = saleOf(db, id);
  if (s?.status !== 'paid') notFound('This bill was not found.');
  if (!['cash', 'upi'].includes(body.to)) bad('Choose Cash or UPI.');
  const toUpi = body.to === 'upi';
  const cash = s.cash - s.change;
  const amount = toUpi ? cash : s.upi;
  if (amount <= 0) bad(toUpi ? 'No cash was taken for this bill.' : 'No UPI was taken for this bill.');
  if (s.day !== businessDate(db, now)) bad('Only a bill of today can be changed.');
  if (one(db, 'SELECT id FROM g_return WHERE sale_id = ?', [id])) bad("Something of this bill came back already, so it can't be changed.");
  if (s.shift_id !== null && one(db, 'SELECT id FROM g_shift WHERE id = ? AND closed_at IS NOT NULL', [s.shift_id])) bad('The shift of this bill is closed and its drawer was counted.');
  const by = approver(db, body, now);
  change(db, 'g_sale', id, { cash: toUpi ? 0 : cash + s.upi, upi: toUpi ? s.upi + cash : 0, change: 0 });
  note(db, 'Approve', 'Bill', s.bill_no, { approval: `Payment of ${money(amount)} changed from ${toUpi ? 'Cash to UPI' : 'UPI to Cash'}, allowed by ${by}` });
  return sale(db, id);
}
