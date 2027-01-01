// OFFA19a: the shift of a cashier at the grocery counter: one open shift for each person, closed by counting the drawer note by note. The rules and
// messages of Modules/Retail/RetailShifts.cs and RetailCashDrawer.cs.
import { bad, conflict, Refusal } from '../refuse.js';
import { change, insert, one } from '../store.js';
import { paise, rupees } from '../money.js';
import { isManager, user } from '../staff.js';
import { decimals, money, settings } from './shelf.js';

const sum = (list, key = 'amount') => list.reduce((total, x) => total + x[key], 0);
const NOTES = [500, 200, 100, 50, 20, 10, 5, 2, 1];
const PIECES = 10000;
const DAY = 86400000;
const notFound = (message) => { throw new Refusal(404, { message }); };

export const openShift = (db) => one(db, 'SELECT * FROM g_shift WHERE person = ? AND closed_at IS NULL ORDER BY id DESC', [user(db).id]);
const countsOf = (text) => (text ?? '').split(' ').filter(Boolean).map((part) => part.split('x').map(Number)).map(([value, count]) => ({ value, count, amount: value * count }));

function figures(db, shift) {
  const sales = db.all("SELECT total, cash, change, upi, khata, discount, saving FROM g_sale WHERE shift_id = ? AND status = 'paid'", [shift.id]);
  const book = db.all("SELECT amount, mode FROM g_khata WHERE shift_id = ? AND kind = 'payment'", [shift.id]);
  const moves = db.all('SELECT * FROM g_cash WHERE shift_id = ? ORDER BY id', [shift.id]);
  const returns = db.all('SELECT amount, refund FROM g_return WHERE shift_id = ?', [shift.id]);
  const by = (list, key, value) => sum(list.filter((x) => x[key] === value));
  const cashSales = sum(sales, 'cash') - sum(sales, 'change');
  const [cashIn, cashOut, khataCash] = [by(moves, 'kind', 'in'), by(moves, 'kind', 'out'), by(book, 'mode', 'cash')];
  const cashBack = by(returns, 'refund', 'cash');
  return { sales, moves, returns, cashBack, upiBack: by(returns, 'refund', 'upi'), cashSales, cashIn, cashOut, khataCash, khataUpi: by(book, 'mode', 'upi'), expected: shift.expected ?? shift.opening + cashSales + khataCash + cashIn - cashOut - cashBack };
}

function report(db, shift) {
  const f = figures(db, shift);
  const all = (key) => rupees(sum(f.sales, key));
  const or = (value) => (value === null ? null : rupees(value));
  return {
    id: shift.id, kind: shift.closed_at ? 'Z' : 'X', userName: shift.name, openedAt: shift.opened_at, closedAt: shift.closed_at, closedBy: shift.closed_by, openingCash: rupees(shift.opening),
    bills: f.sales.length, sales: all('total'), cashSales: rupees(f.cashSales), upiSales: all('upi'), khataSales: all('khata'), discounts: all('discount'), saving: all('saving'),
    returns: f.returns.length, cashRefunds: rupees(f.cashBack), upiRefunds: rupees(f.upiBack), khataCashIn: rupees(f.khataCash), khataUpiIn: rupees(f.khataUpi), expectedCash: rupees(f.expected), countedCash: or(shift.counted),
    difference: or(shift.difference), counts: countsOf(shift.counts), note: shift.note, cashIn: rupees(f.cashIn), cashOut: rupees(f.cashOut),
    moves: f.moves.map((m) => ({ id: m.id, kind: m.kind, amount: rupees(m.amount), reason: m.reason, at: m.at, byName: m.who })),
  };
}

export function current(db) {
  const shift = openShift(db);
  return { shiftsRequired: settings(db).shiftsRequired, shift: shift && report(db, shift) };
}
export function open(db, { openingCash: cash = null }, now) {
  if (openShift(db)) conflict('Your shift is already open.');
  if (cash === null) bad('Type the cash in the drawer at the start (0 if none).');
  if (!(cash >= 0 && cash <= 100000)) bad('The opening cash must be between ₹0 and ₹1,00,000.');
  if (!decimals(cash, 2)) bad('Use at most 2 decimals in the amount.');
  const { id, name } = user(db);
  insert(db, 'g_shift', { person: id, name, opened_at: now.toISOString(), opening: paise(cash) });
  return report(db, openShift(db));
}

function close(db, shift, body, now) {
  if (!body.counts) bad('Count the cash in the drawer, note by note.');
  const counts = Object.entries(body.counts).map(([key, count]) => {
    if (!NOTES.includes(Number(key)) || !/^\d+$/.test(key)) bad(`₹${key} is not a note or coin the drawer takes.`);
    if (!(Number.isInteger(count) && count >= 0 && count <= PIECES)) bad(`Enter between 0 and ${PIECES} pieces of ₹${key}.`);
    return [Number(key), count];
  }).filter(([, count]) => count > 0).sort((a, b) => b[0] - a[0]);
  const note = String(body.note ?? '').trim();
  if (note.length > 200) bad('Keep the note to 200 letters.');
  const { expected } = figures(db, shift);
  const counted = counts.reduce((all, [value, count]) => all + value * count * 100, 0);
  const difference = counted - expected;
  if (difference !== 0 && !note) bad(difference < 0 ? `The drawer is ₹${money(-difference)} short. Write a note for the manager.` : `The drawer has ₹${money(difference)} more than expected. Write a note for the manager.`);
  change(db, 'g_shift', shift.id, { expected, counted, difference, counts: counts.map(([value, count]) => `${value}x${count}`).join(' '), note: note || null, closed_at: now.toISOString(), closed_by: user(db).name });
  return report(db, one(db, 'SELECT * FROM g_shift WHERE id = ?', [shift.id]));
}
export const closeMine = (db, body, now) => close(db, openShift(db) ?? notFound('You have no open shift.'), body, now);
const shiftOf = (db, id) => one(db, 'SELECT * FROM g_shift WHERE id = ?', [id]) ?? notFound('This shift was not found.');
export function closeOther(db, id, body, now) {
  const shift = shiftOf(db, id);
  if (shift.closed_at) conflict('This shift is already closed.');
  return close(db, shift, body, now);
}
export function reportOf(db, id) {
  const shift = shiftOf(db, id);
  if (!isManager(db) && shift.person !== user(db).id) throw new Refusal(403, { message: 'You can see only your own shifts.' });
  return report(db, shift);
}
export function shifts(db, { days }, now) {
  const span = Math.min(90, Math.max(1, Number(days ?? 7) || 1));
  const or = (value) => (value === null ? null : rupees(value));
  return db.all('SELECT * FROM g_shift WHERE opened_at >= ? OR closed_at IS NULL ORDER BY opened_at DESC, id DESC LIMIT 200', [new Date(now.getTime() - span * DAY).toISOString()]).map((s) => ({
    id: s.id, userName: s.name, openedAt: s.opened_at, closedAt: s.closed_at, closedBy: s.closed_by, openingCash: rupees(s.opening), expectedCash: or(s.expected), countedCash: or(s.counted), difference: or(s.difference), note: s.note,
  }));
}

// Cash in or out of the open drawer, also for an expense that was paid from it.
export function move(db, shift, kind, amount, reason, now) {
  insert(db, 'g_cash', { shift_id: shift.id, kind, amount, reason: reason.slice(0, 100), at: now.toISOString(), who: user(db).name });
}
// An expense paid from the drawer of the person (../till.js). false: no shift is open, or it opened after that expense.
export function noteExpense(db, kind, amount, reason, now, openedBefore = null) {
  const shift = openShift(db);
  if (!shift || (openedBefore && shift.opened_at > openedBefore)) return false;
  move(db, shift, kind, amount, reason, now);
  return true;
}
export function moveCash(db, body, now) {
  if (!['in', 'out'].includes(body.kind)) bad('Choose cash in or cash out.');
  if (!(body.amount > 0 && body.amount <= 1000000)) bad('Enter an amount above 0, up to 10,00,000.');
  if (!decimals(body.amount, 2)) bad('Use at most 2 decimals in the amount.');
  const reason = String(body.reason ?? '').trim();
  if (!reason) bad('Give a reason, for example "Change from the bank".');
  if (reason.length > 100) bad('The reason can be at most 100 characters.');
  const shift = openShift(db) ?? notFound('You have no open shift.');
  const { expected } = figures(db, shift);
  if (body.kind === 'out' && paise(body.amount) > expected) bad(`The drawer should hold only ₹${money(expected)}.`);
  move(db, shift, body.kind, paise(body.amount), reason, now);
  return report(db, shift);
}
