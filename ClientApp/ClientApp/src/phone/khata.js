// OFFA5b: khata. A regular guest takes the food today and pays on a later day. The rules and messages of Modules/Billing/Dues.cs and of the guest
// list in Modules/Loyalty/Loyalty.cs (without points). A bill on due stays Unpaid; the money comes in with the usual payment of the bill.
import { bad, checkFields, conflict, missing, Refusal, text } from './refuse.js';
import { insert, one, read, save } from './store.js';
import { paise, rupees } from './money.js';
import { businessDate } from './shop.js';
import { orderOf } from './orders.js';
import { finishPaid } from './kitchen.js';
import { billDto, billOf, dueOf } from './bills.js';
import { notCredited } from './credit.js';

const MOST_GUESTS = 200;
const MOST = 100000000; // Rs 10,00,000

// Indian numbers are kept as their last 10 digits: +91 98250 12345 and 09825012345 are the same guest.
export function plainPhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length >= 6 && digits.length <= 15 ? digits : null;
}

const customerDto = (c) => ({
  id: c.id, name: c.name, phone: c.phone, points: 0, visits: 0, spent: 0, lastVisitAt: null, consentAt: c.at, groupId: null, email: null,
  birthdayDay: null, birthdayMonth: null, anniversaryDay: null, anniversaryMonth: null, noMessages: false, favourite: false,
});
const customerOf = (db, id) => one(db, 'SELECT * FROM customer WHERE id = ?', [id]);

export function customers(db, search) {
  const words = String(search ?? '').trim();
  const digits = words.replace(/\D/g, '');
  const like = (value) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
  const [where, params] = digits.length >= 3 ? ["phone LIKE ? OR name LIKE ? ESCAPE '\\'", [like(digits), like(words)]] : ["name LIKE ? ESCAPE '\\'", [like(words)]];
  return db.all(`SELECT * FROM customer WHERE ${where} ORDER BY at DESC, name LIMIT ${MOST_GUESTS}`, params).map(customerDto);
}

export const customerByPhone = (db, phone) => {
  const found = one(db, 'SELECT * FROM customer WHERE phone = ?', [plainPhone(phone)]);
  return found ? customerDto(found) : missing();
};

export function addCustomer(db, body, now) {
  if (body.consent !== true) checkFields({ consent: ['Ask the guest first: they must agree to be remembered for loyalty points.'] });
  const name = text(body.name);
  if (!name || name.length > 60) checkFields({ name: ["Enter the guest's name (up to 60 characters)."] });
  const phone = plainPhone(body.phone);
  if (!phone) checkFields({ phone: ["Enter the guest's mobile number."] });
  if (one(db, 'SELECT id FROM customer WHERE phone = ?', [phone])) checkFields({ phone: ['A guest with this mobile number is already in the list.'] });
  return customerDto(customerOf(db, insert(db, 'customer', { name, phone, at: now.toISOString() })));
}

// On from the start: a small shop needs no setting first. The owner can turn it off in Billing settings.
export const dueSettings = (db) => ({ dueEnabled: true, maxDuePerGuest: 5000, ...read(db, 'dues') });
export function saveDueSettings(db, body) {
  const most = paise(body.maxDuePerGuest ?? 0);
  if (!(most > 0 && most <= MOST)) bad('The most a guest can owe must be above 0 and at most 1000000 rupees.');
  save(db, 'dues', { dueEnabled: Boolean(body.dueEnabled), maxDuePerGuest: rupees(most) });
  return dueSettings(db);
}

const noGuest = () => { throw new Refusal(404, { message: 'Guest not found.' }); };

// The server asks a cashier for a manager PIN above the limit; the owner passes. On this phone everybody is the owner.
export function putOnDue(db, id, body, now) {
  if (!one(db, 'SELECT id FROM bill WHERE id = ?', [id])) throw new Refusal(404, { message: 'Bill not found.' });
  const bill = billOf(db, id);
  if (!dueSettings(db).dueEnabled) bad('Pay later (due) is turned off. The owner can turn it on in Billing settings.');
  if (bill.status === 'Void') conflict('This bill is void.');
  if (bill.status === 'Paid') conflict('This bill is already paid.');
  notCredited(db, id, conflict);
  if (one(db, 'SELECT bill_id FROM due WHERE bill_id = ?', [id])) conflict('This bill is already on due.');
  if (bill.version !== body.version) conflict('This bill was changed on another screen.');
  if (!Number.isInteger(body.customerId)) bad('Choose the loyalty guest who will pay later.');
  const guest = customerOf(db, body.customerId) ?? noGuest();
  const amount = dueOf(db, bill);
  if (amount <= 0) conflict('Nothing is due on this bill.');
  insert(db, 'due', { bill_id: id, customer_id: guest.id, at: now.toISOString(), amount });
  db.run('UPDATE bill SET version = version + 1 WHERE id = ?', [id]);
  finishPaid(db, orderOf(db, bill.order_id), now);
  return billDto(db, billOf(db, id));
}

// Bills still owed: on due, not paid and not void. A void bill, or one with a credit note, leaves the khata at once.
const openBills = (db, customerId = null) => db.all(`SELECT b.id, b.number, b.date, b.total, b.version, d.customer_id, d.at,
    (SELECT COALESCE(SUM(p.amount), 0) FROM payment p WHERE p.bill_id = b.id) AS paid
  FROM due d JOIN bill b ON b.id = d.bill_id WHERE b.status = 'Unpaid' AND b.id NOT IN (SELECT bill_id FROM credit_note) ${customerId === null ? '' : 'AND d.customer_id = ?'} ORDER BY d.at, b.id`, customerId === null ? [] : [customerId])
  .map((b) => ({ ...b, due: Math.max(b.total - b.paid, 0) })).filter((b) => b.due > 0);

export function dues(db) {
  const guests = new Map();
  openBills(db).forEach((b) => {
    const g = guests.get(b.customer_id) ?? { bills: 0, total: 0, oldestAt: b.at };
    guests.set(b.customer_id, { ...g, bills: g.bills + 1, total: g.total + b.due });
  });
  return [...guests].map(([customerId, g]) => {
    const { name, phone } = customerOf(db, customerId);
    return { customerId, name, phone, bills: g.bills, total: rupees(g.total), oldestAt: g.oldestAt };
  });
}

export function duesOfGuest(db, customerId) {
  const guest = customerOf(db, customerId) ?? noGuest();
  const list = openBills(db, customerId);
  return {
    customerId, name: guest.name, phone: guest.phone, total: rupees(list.reduce((sum, b) => sum + b.due, 0)),
    bills: list.map((b) => ({ billId: b.id, invoiceNumber: b.number, businessDate: b.date, dueAt: b.at, total: rupees(b.total), paid: rupees(b.paid), due: rupees(b.due), version: b.version })),
  };
}

// For the day report: put on due on bills of this day, and money that came in on this day for bills on due, also of earlier days.
export function dueOfDay(db, date) {
  const given = one(db, "SELECT COALESCE(SUM(d.amount), 0) AS n FROM due d JOIN bill b ON b.id = d.bill_id WHERE b.date = ? AND b.status <> 'Void'", [date]).n;
  const near = (days) => new Date(Date.parse(date) + days * 86400000).toISOString();
  const collected = db.all(`SELECT p.at, p.amount FROM payment p JOIN due d ON d.bill_id = p.bill_id JOIN bill b ON b.id = p.bill_id
    WHERE b.status <> 'Void' AND p.at > d.at AND p.at >= ? AND p.at < ? AND p.method IN ('Cash', 'Upi')`, [near(-1), near(2)])
    .filter((p) => businessDate(db, new Date(p.at)) === date).reduce((sum, p) => sum + p.amount, 0);
  return { dueGiven: rupees(given), dueCollected: rupees(collected) };
}
