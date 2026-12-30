// OFFA14b: the guests of the shop, their loyalty points, what they ate before, and their khata name. Rules, messages and texts of
// Modules/Loyalty/Loyalty.cs and Modules/Billing/CustomerHistory.cs. Nobody is kept without having agreed, and Forget takes everything away.
import { bad, checkFields, missing, text } from './refuse.js';
import { change, insert, one, read, save } from './store.js';
import { divide, paise, rupees } from './money.js';
import { linesOf } from './orders.js';
import { idList } from './options.js';

const MOST_GUESTS = 200;
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Indian numbers are kept as their last 10 digits: +91 98250 12345 and 09825012345 are the same guest.
export function plainPhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length >= 6 && digits.length <= 15 ? digits : null;
}

const customerDto = (c) => ({
  id: c.id, name: c.name, phone: c.phone, points: c.points, visits: c.visits, spent: rupees(c.spent), lastVisitAt: c.last_visit, consentAt: c.at, groupId: c.group_id, email: c.email,
  birthdayDay: c.birthday_day, birthdayMonth: c.birthday_month, anniversaryDay: c.anniversary_day, anniversaryMonth: c.anniversary_month,
  noMessages: Boolean(c.no_messages), favourite: Boolean(c.favourite),
});
export const customerOf = (db, id) => one(db, 'SELECT * FROM customer WHERE id = ?', [id]);
const byPhone = (db, phone) => one(db, 'SELECT * FROM customer WHERE phone = ?', [plainPhone(phone)]);

export function customers(db, search) {
  const words = String(search ?? '').trim();
  const digits = words.replace(/\D/g, '');
  const like = (value) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
  const [where, params] = digits.length >= 3 ? ["phone LIKE ? OR name LIKE ? ESCAPE '\\'", [like(digits), like(words)]] : ["name LIKE ? ESCAPE '\\'", [like(words)]];
  return db.all(`SELECT * FROM customer WHERE ${where} ORDER BY COALESCE(last_visit, at) DESC, name COLLATE NOCASE LIMIT ${MOST_GUESTS}`, params).map(customerDto);
}
export const customerByPhone = (db, phone) => customerDto(byPhone(db, phone) ?? missing());

const field = (name, message) => checkFields({ [name]: [message] });
function checked(db, body, id) {
  const name = text(body.name);
  if (!name || name.length > 60) field('name', "Enter the guest's name (up to 60 characters).");
  const phone = plainPhone(body.phone) ?? field('phone', "Enter the guest's mobile number.");
  if (one(db, 'SELECT id FROM customer WHERE phone = ? AND id <> ?', [phone, id])) field('phone', 'A guest with this mobile number is already in the list.');
  return { name, phone };
}

// Left out: the details stay as they are. Sent: they take the place of the old ones. A day and month without a year; 29 February is a day too.
function details(d) {
  if (!d) return {};
  const email = text(d.email)?.toLowerCase() ?? null;
  if (email && (email.length > 120 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) field('email', 'Enter an email address like name@example.com, or leave it empty.');
  const day = (name) => {
    const [d1, m1] = [d[`${name}Day`] ?? null, d[`${name}Month`] ?? null];
    if ((d1 !== null || m1 !== null) && !(d1 >= 1 && d1 <= (DAYS[m1 - 1] ?? 0))) field(name, `Choose a real day and month for the ${name}, or leave both empty.`);
    return { [`${name}_day`]: d1, [`${name}_month`]: m1 };
  };
  return { email, ...day('birthday'), ...day('anniversary'), no_messages: d.noMessages ? 1 : 0, favourite: d.favourite ? 1 : 0 };
}

export function addCustomer(db, body, now) {
  if (body.consent !== true) field('consent', 'Ask the guest first: they must agree to be remembered for loyalty points.');
  const row = { ...checked(db, body, 0), ...details(body.details) };
  return customerDto(customerOf(db, insert(db, 'customer', { ...row, at: now.toISOString() })));
}

export function saveCustomer(db, id, body) {
  if (!customerOf(db, id)) missing();
  change(db, 'customer', id, { ...checked(db, body, id), ...details(body.details) });
  return customerDto(customerOf(db, id));
}

// Bills keep what was printed on them.
export function forget(db, id) {
  if (!customerOf(db, id)) missing();
  db.run('DELETE FROM point_move WHERE customer_id = ?', [id]);
  db.run('DELETE FROM customer WHERE id = ?', [id]);
}

export function moves(db, id) {
  if (!customerOf(db, id)) missing();
  return db.all('SELECT * FROM point_move WHERE customer_id = ? ORDER BY at DESC, id DESC LIMIT 50', [id])
    .map((m) => ({ id: m.id, kind: m.kind, points: m.points, balanceAfter: m.balance, at: m.at, note: m.note }));
}

// ---- points ----
export const loyalty = (db) => ({ enabled: false, rupeesPerPoint: 100, pointValue: 1, ...read(db, 'loyalty') });
export function saveLoyalty(db, body) {
  const [rate, value] = [body.rupeesPerPoint ?? 0, body.pointValue ?? 0];
  if (!(rate >= 1 && rate <= 10000)) field('rupeesPerPoint', 'Enter 1 to 10000 rupees for one point.');
  if (!(value >= 0 && value <= 100)) field('pointValue', 'Enter 0 to 100 rupees for one point.');
  save(db, 'loyalty', { enabled: Boolean(body.enabled), rupeesPerPoint: divide(paise(rate), 100), pointValue: rupees(paise(value)) });
  return loyalty(db);
}

function addMove(db, guest, bill, kind, points, now) {
  const balance = guest.points + points;
  change(db, 'customer', guest.id, { points: balance });
  insert(db, 'point_move', { customer_id: guest.id, bill_id: bill.id, kind, points, balance, at: now.toISOString(), note: bill.number });
  return balance;
}

// The guest pays this many paise with points. The answer is the number of points.
export function redeem(db, bill, amount, now) {
  if (!plainPhone(bill.customer_phone)) bad("Add the guest's mobile number to the order to use loyalty points.");
  const { enabled, pointValue } = loyalty(db);
  if (!enabled || pointValue <= 0) bad('Loyalty points are turned off for this outlet.');
  const guest = byPhone(db, bill.customer_phone) ?? bad('This mobile number is not a loyalty guest.');
  const value = paise(pointValue);
  if (amount < value || amount % value !== 0) bad(`Use whole points: one point is worth ${pointValue} rupees.`);
  const points = amount / value;
  if (points > guest.points) bad(`The guest has only ${guest.points} points.`);
  addMove(db, guest, bill, 'Redeem', -points, now);
  return points;
}

// A paid bill is a visit. What was paid with points earns no new ones.
export function earn(db, bill, payments, now) {
  const { enabled, rupeesPerPoint } = loyalty(db);
  const guest = plainPhone(bill.customer_phone) && enabled ? byPhone(db, bill.customer_phone) : null;
  if (!guest) return;
  change(db, 'customer', guest.id, { visits: guest.visits + 1, spent: guest.spent + bill.total, last_visit: now.toISOString() });
  const money = bill.total - payments.filter((p) => p.method === 'Points').reduce((sum, p) => sum + p.amount, 0);
  const points = Math.max(0, Math.floor(money / (rupeesPerPoint * 100)));
  const balance = points > 0 ? addMove(db, guest, bill, 'Earn', points, now) : guest.points;
  change(db, 'bill', bill.id, { points_earned: points, points_balance: balance });
}

// The bill is void or has a credit note: earned points go, spent ones come back; never below 0.
export function takeBack(db, bill, now) {
  const list = db.all('SELECT * FROM point_move WHERE bill_id = ? ORDER BY id', [bill.id]);
  if (list.length === 0 || list.some((m) => m.kind === 'Reverse')) return;
  const guest = customerOf(db, list[0].customer_id);
  const net = list.reduce((sum, m) => sum + m.points, 0);
  if (guest && net !== 0) addMove(db, guest, bill, 'Reverse', Math.max(-net, -guest.points), now);
}

// ---- what the guest had before ----
const RECENT = 30 * 86400000;
// The number was typed in many ways, so it is compared here and not in the database.
const billsOf = (db, guest) => db.all("SELECT * FROM bill WHERE status = 'Paid' AND customer_phone IS NOT NULL AND id NOT IN (SELECT bill_id FROM credit_note) ORDER BY id")
  .filter((b) => plainPhone(b.customer_phone) === guest.phone);

export function history(db, id, now) {
  const guest = customerOf(db, id) ?? missing();
  const bills = billsOf(db, guest).map((b) => ({ ...b, at: b.paid_at ?? b.issued_at, items: linesOf(db, b.order_id) }));
  const spent = bills.reduce((sum, b) => sum + b.total, 0);
  const dishes = new Map();
  bills.flatMap((b) => b.items).filter((l) => !l.open).sort((a, b) => a.id - b.id)
    .forEach((l) => dishes.set(l.item_id, { menuItemId: l.item_id, name: l.name, quantity: (dishes.get(l.item_id)?.quantity ?? 0) + l.quantity }));
  const newest = [...bills].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
  return {
    customerId: guest.id, name: guest.name, visits: bills.length, spent: rupees(spent), averageBill: bills.length ? rupees(divide(spent, bills.length)) : 0, customerSince: guest.at,
    lastVisitAt: newest[0]?.at ?? guest.last_visit,
    topDishes: [...dishes.values()].sort((a, b) => b.quantity - a.quantity || a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'en')).slice(0, 5),
    recentOrders: newest.filter((b) => Date.parse(b.at) >= now.getTime() - RECENT)
      .map((b) => ({ orderId: b.order_id, billId: b.id, date: b.date, total: rupees(b.total), items: b.items.map((l) => `${l.quantity} x ${l.name}`) })),
  };
}

// Today's price of one line, or why it cannot be ordered again.
function today(db, line) {
  if (line.open) return { problem: 'open-item' };
  const item = one(db, 'SELECT * FROM item WHERE id = ? AND deleted = 0', [line.item_id]);
  if (!item) return { problem: 'removed' };
  const option = (id) => one(db, 'SELECT * FROM item_option WHERE id = ? AND item_id = ?', [id, item.id]);
  const parts = [...(line.size_id ? [option(line.size_id)] : []), ...idList(line.extra_ids).map(option)];
  const wrong = parts.find((p) => !p?.available);
  if (wrong !== undefined) return { problem: wrong ? 'sold-out' : 'removed' };
  if (!item.available) return { problem: 'sold-out' };
  return { problem: null, price: parts.reduce((sum, p) => sum + p.price, line.size_id ? 0 : item.price) };
}

export function reorder(db, id, orderId) {
  if (orderId === undefined) bad('Choose the order to repeat.');
  const guest = customerOf(db, id) ?? missing();
  if (!billsOf(db, guest).some((b) => b.order_id === Number(orderId))) missing();
  return {
    orderId: Number(orderId),
    lines: linesOf(db, Number(orderId)).map((l) => {
      const { problem, price = 0 } = today(db, l);
      return {
        menuItemId: l.item_id, variantId: l.size_id, addOnIds: idList(l.extra_ids), choiceIds: idList(l.choice_ids), name: l.name, quantity: l.quantity,
        measure: l.grams === null ? null : l.grams / 1000, note: l.note, price: rupees(price), available: problem === null, problem,
      };
    }),
  };
}
