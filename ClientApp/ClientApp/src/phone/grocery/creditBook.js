// OFFA19a: khata of a grocery shop: customers whom the owner lets buy on credit up to a limit. The rules and messages of Modules/Retail/RetailKhataBook.cs.
import { bad, conflict, missing, Refusal, text } from '../refuse.js';
import { change, insert, one } from '../store.js';
import { paise, rupees } from '../money.js';
import { billing, store } from '../shop.js';
import { isManager, user } from '../staff.js';
import { decimals, money } from './shelf.js';
import { openShift } from './drawer.js';

const OWED = "SELECT COALESCE(SUM(CASE WHEN kind = 'bill' THEN amount ELSE -amount END), 0) AS owed FROM g_khata WHERE customer_id = ?";
export const owedBy = (db, id) => one(db, OWED, [id]).owed;
const dto = (db, c) => {
  const balance = owedBy(db, c.id);
  return { id: c.id, name: c.name, phone: c.phone, creditLimit: rupees(c.most), isActive: Boolean(c.active), note: c.note, balance: rupees(balance), available: rupees(Math.max(0, c.most - balance)) };
};
const customerOf = (db, id) => one(db, 'SELECT * FROM g_customer WHERE id = ?', [id]) ?? missing();

export function customers(db, { q, all }) {
  const words = String(q ?? '').trim();
  const digits = words.replace(/\D/g, '');
  const where = [all === 'true' && isManager(db) ? '1' : 'active = 1'];
  const params = [];
  if (words) {
    where.push(`(instr(lower(name), ?) > 0${digits.length >= 4 ? ' OR instr(phone, ?) > 0' : ''})`);
    params.push(words.toLowerCase(), ...(digits.length >= 4 ? [digits] : []));
  }
  return db.all(`SELECT * FROM g_customer WHERE ${where.join(' AND ')} ORDER BY name COLLATE NOCASE, id LIMIT 200`, params).map((c) => dto(db, c));
}
export function customer(db, id) {
  const c = customerOf(db, id);
  const entries = db.all('SELECT k.*, s.number, EXISTS (SELECT 1 FROM g_khata x WHERE x.corrects = k.id) AS corrected FROM g_khata k LEFT JOIN g_sale s ON s.id = k.sale_id WHERE k.customer_id = ? ORDER BY k.id DESC LIMIT 100', [id])
    .map((k) => ({ id: k.id, kind: k.kind, amount: rupees(k.amount), mode: k.mode, saleNumber: k.number, note: k.note, createdAt: k.at, createdBy: k.who, correctsId: k.corrects, corrected: Boolean(k.corrected) }));
  return { customer: dto(db, c), entries };
}

export function saveCustomer(db, body, id = null) {
  if (id !== null) customerOf(db, id);
  const name = text(body.name);
  if (!name) bad("Type the customer's name.");
  if (name.length > 60) bad('Keep the name to 60 letters.');
  let phone = text(body.phone);
  if (phone) {
    phone = phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (phone.length !== 10) bad('Type a 10-digit mobile number, or leave it empty.');
    if (one(db, 'SELECT id FROM g_customer WHERE phone = ? AND id <> ?', [phone, id ?? 0])) conflict('Another customer has this mobile number.');
  }
  const limit = body.creditLimit;
  if (!(limit > 0 && limit <= 100000)) bad('The credit limit must be more than ₹0, up to ₹1,00,000.');
  if (!decimals(limit, 2)) bad('Use at most 2 decimals in the credit limit.');
  const note = text(body.note);
  if (note?.length > 100) bad('Keep the note to 100 letters.');
  const row = { name, phone, most: paise(limit), active: body.isActive === false ? 0 : 1, note };
  const saved = id ?? insert(db, 'g_customer', row);
  if (id !== null) change(db, 'g_customer', id, row);
  return dto(db, customerOf(db, saved));
}

const add = (db, now, row) => insert(db, 'g_khata', { at: now.toISOString(), who: user(db).name, ...row });

// Before a bill is paid with a part on khata: room is what is left of the bill after UPI.
export function checkBill(db, customerId, khata, amount, room) {
  if (customerId == null) bad('Pick the customer whose khata this bill goes on.');
  const c = one(db, 'SELECT * FROM g_customer WHERE id = ? AND active = 1', [customerId]) ?? bad("This customer can't buy on khata. Ask the owner.");
  if (!decimals(khata, 2)) bad('Use at most 2 decimals in the khata amount.');
  if (amount > room) bad("The khata amount can't be more than what is left of the bill after UPI.");
  const free = c.most - owedBy(db, c.id);
  if (amount > free) bad(`${c.name} can take ₹${money(Math.max(0, free))} more on khata. Take the rest in cash or UPI.`);
  return c.id;
}
export const putBill = (db, customerId, saleId, amount, now) => add(db, now, { customer_id: customerId, kind: 'bill', amount, sale_id: saleId });

export function pay(db, id, body, now) {
  const c = customerOf(db, id);
  const mode = String(body.mode ?? '').trim().toLowerCase();
  if (!['cash', 'upi'].includes(mode)) bad('Choose how the money came: cash or UPI.');
  if (!(body.amount > 0)) bad('Type the amount the customer paid.');
  if (!decimals(body.amount, 2)) bad('Use at most 2 decimals in the amount.');
  const balance = owedBy(db, id);
  if (paise(body.amount) > balance) bad(`${c.name} owes ₹${money(Math.max(0, balance))}. Take at most that.`);
  const note = text(body.note);
  if (note?.length > 100) bad('Keep the note to 100 letters.');
  add(db, now, { customer_id: id, kind: 'payment', amount: paise(body.amount), mode, note, shift_id: openShift(db)?.id ?? null });
  return dto(db, c);
}

// A payment that was typed wrong: a second line takes it back, nothing is changed or removed.
export function takeBack(db, id, body, now) {
  const reason = text(body.reason) ?? bad('Write why the payment is taken back.');
  if (reason.length > 80) bad('Keep the reason to 80 letters.');
  const payment = one(db, "SELECT * FROM g_khata WHERE id = ? AND kind = 'payment'", [id]);
  if (!payment) throw new Refusal(404, { message: 'This payment was not found.' });
  if (payment.corrects !== null) bad('This line is a correction already.');
  if (one(db, 'SELECT id FROM g_khata WHERE corrects = ?', [id])) conflict('This payment was already taken back.');
  const open = payment.shift_id !== null && one(db, 'SELECT id FROM g_shift WHERE id = ? AND closed_at IS NULL', [payment.shift_id]);
  add(db, now, { customer_id: payment.customer_id, kind: 'payment', amount: -payment.amount, mode: payment.mode, note: `Correction: ${reason}`, shift_id: open ? payment.shift_id : null, corrects: id });
  return dto(db, customerOf(db, payment.customer_id));
}

// A polite reminder to a customer who owes money. No link here: the khata is only in this phone, so the message has the UPI ID instead.
const known = (db, id) => { const c = one(db, 'SELECT * FROM g_customer WHERE id = ?', [id]); if (!c) throw new Refusal(404, { message: 'This customer is not in your khata.' }); return c; };
export const reminders = (db) => db.all('SELECT id, reminded_at FROM g_customer WHERE reminded_at IS NOT NULL ORDER BY id').map((c) => ({ customerId: c.id, at: c.reminded_at }));
export function reminder(db, id) {
  const c = known(db, id);
  const owed = owedBy(db, id);
  if (owed <= 0) bad(`${c.name} owes nothing.`);
  return { token: null, shop: store(db).restaurantName, balance: rupees(owed), upiId: text(billing(db).upiId) };
}
export function markReminded(db, id, now) {
  known(db, id);
  change(db, 'g_customer', id, { reminded_at: now.toISOString() });
  return { customerId: id, at: now.toISOString() };
}
