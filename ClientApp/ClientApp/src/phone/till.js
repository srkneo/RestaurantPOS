// OFFA5: the cash drawer and the money spent, with the rules and messages of Modules/Billing/DayCloseService.cs and Expenses.cs.
import { bad, checkFields, conflict, Refusal, text } from './refuse.js';
import { change, insert, one } from './store.js';
import { paise, rupees } from './money.js';
import { businessDate, isDate } from './shop.js';
import { noteExpense } from './grocery/drawer.js';

const MOST = 100000000; // Rs 10,00,000
const ABOVE_0 = 'Enter an amount above 0, up to 10,00,000.';
const CATEGORIES = ['Vegetables', 'Groceries', 'Milk', 'Gas', 'Salary', 'Rent', 'Electricity', 'Repairs', 'Other'];
export const sum = (list, key = 'amount') => list.reduce((total, x) => total + x[key], 0);
const pick = (list, value) => list.find((x) => x.toLowerCase() === String(value ?? '').trim().toLowerCase());

function cash(value, message, least = 0) {
  const amount = paise(value ?? Number.NaN);
  if (!(amount >= least && amount <= MOST)) bad(message);
  return amount;
}

export const currentOf = (db) => one(db, 'SELECT * FROM shift WHERE closed_at IS NULL');
const movesOf = (db, id) => db.all('SELECT * FROM cash_move WHERE shift_id = ? ORDER BY id', [id]);

// Cash taken since the drawer was opened. A bill that was voided after it was paid does not count: the cash went back.
const cashSales = (db, shift, until = '9') => sum(db.all(
  "SELECT p.amount FROM payment p JOIN bill b ON b.id = p.bill_id WHERE b.status <> 'Void' AND p.method = 'Cash' AND p.at >= ? AND p.at < ?", [shift.opened_at, until]));

function figures(db, shift, until) {
  const moves = movesOf(db, shift.id);
  const [cashIn, cashOut] = ['In', 'Out'].map((kind) => sum(moves.filter((m) => m.kind === kind)));
  const sales = shift.closed_at ? shift.cash_sales : cashSales(db, shift, until);
  return { moves, cashIn, cashOut, sales, expected: shift.closed_at ? shift.expected : shift.opening + sales + cashIn - cashOut };
}

export function shiftDto(db, shift) {
  const f = figures(db, shift);
  const counted = shift.counted === null ? null : rupees(shift.counted);
  return {
    id: shift.id, status: shift.closed_at ? 'Closed' : 'Open', businessDate: shift.date, openedAt: shift.opened_at, openingCash: rupees(shift.opening),
    cashSales: rupees(f.sales), cashIn: rupees(f.cashIn), cashOut: rupees(f.cashOut), expectedCash: rupees(f.expected), closedAt: shift.closed_at,
    countedCash: counted, difference: counted === null ? null : rupees(shift.counted - f.expected), closeNote: shift.note, version: shift.version,
    movements: f.moves.map((m) => ({ id: m.id, kind: m.kind, amount: rupees(m.amount), reason: m.reason, at: m.at })),
  };
}

export const currentShift = (db) => { const shift = currentOf(db); return { shift: shift && shiftDto(db, shift) }; };
export function shiftsOf(db, date, now) {
  if (date && !isDate(date)) checkFields({ date: ['Use the date format yyyy-MM-dd.'] });
  return db.all('SELECT * FROM shift WHERE date = ? ORDER BY opened_at', [date || businessDate(db, now)]).map((s) => shiftDto(db, s));
}

export function openShift(db, body, now) {
  if (currentOf(db)) conflict('A shift is already open. Close it first.');
  const opening = cash(body.openingCash, 'Enter the cash in the drawer, from 0 to 10,00,000.');
  insert(db, 'shift', { date: businessDate(db, now), opened_at: now.toISOString(), opening, version: 1 });
  return shiftDto(db, currentOf(db));
}

export function move(db, shift, kind, amount, reason, now) {
  insert(db, 'cash_move', { shift_id: shift.id, kind, amount, reason: reason.slice(0, 100), at: now.toISOString() });
  db.run('UPDATE shift SET version = version + 1 WHERE id = ?', [shift.id]);
}

export function addMovement(db, body, now) {
  const shift = currentOf(db) ?? bad('Open a shift first.');
  const kind = pick(['In', 'Out'], body.kind) ?? bad('Choose cash in or cash out.');
  const amount = cash(body.amount, ABOVE_0, 1);
  const reason = text(body.reason) ?? bad('Give a reason, for example "Milk vendor".');
  if (reason.length > 100) bad('The reason can be at most 100 characters.');
  move(db, shift, kind, amount, reason, now);
  return shiftDto(db, currentOf(db));
}

// The figures are kept as they were when the drawer was counted; a bill voided later does not change a closed shift.
export function closeShift(db, body, now) {
  const shift = currentOf(db) ?? bad('No shift is open.');
  if (shift.version !== body.version) conflict('This shift was changed on another screen. Check the amounts again.');
  const counted = cash(body.countedCash, 'Enter the cash counted, from 0 to 10,00,000.');
  const note = text(body.note);
  if (note?.length > 200) bad('The note can be at most 200 characters.');
  const closed = now.toISOString();
  const f = figures(db, shift, closed);
  change(db, 'shift', shift.id, { cash_sales: f.sales, expected: f.expected, counted, closed_at: closed, note, version: shift.version + 1 });
  return shiftDto(db, one(db, 'SELECT * FROM shift WHERE id = ?', [shift.id]));
}

const expenseDto = (e, corrected = false) => ({
  id: e.id, businessDate: e.date, category: e.category, amount: rupees(e.amount), paidFrom: e.paid_from, note: e.note, at: e.at, correctsId: e.corrects_id, corrected,
});
const expenseOf = (db, id) => one(db, 'SELECT * FROM expense WHERE id = ?', [id]);

export function expensesOf(db, date, now) {
  if (date && !isDate(date)) bad('Use date=YYYY-MM-DD.');
  const day = date || businessDate(db, now);
  const list = db.all('SELECT * FROM expense WHERE date = ? ORDER BY at, id', [day]);
  return {
    businessDate: day, total: rupees(sum(list)), fromTill: rupees(sum(list.filter((e) => e.paid_from === 'Till'))),
    expenses: list.map((e) => expenseDto(e, list.some((c) => c.corrects_id === e.id))),
  };
}

// drawer: does money leave the open drawer? Not when the right line takes the place of one from a drawer that was counted already.
export function addExpense(db, body, now, drawer = true) {
  const category = pick(CATEGORIES, body.category) ?? bad('Choose a category from the list.');
  const paidFrom = pick(['Till', 'Other'], body.paidFrom) ?? bad('Choose paid from the till or from elsewhere.');
  const amount = cash(body.amount, ABOVE_0, 1);
  const note = text(body.note);
  if (note?.length > 100) bad('The note can be at most 100 characters.');
  if (paidFrom === 'Till' && drawer) {
    const shift = currentOf(db);
    const what = `Expense: ${category}${note ? ` - ${note}` : ''}`;
    if (shift) move(db, shift, 'Out', amount, what, now);
    else if (!noteExpense(db, 'out', amount, what, now)) bad('Open a till shift first, or choose paid from elsewhere.');
  }
  return expenseDto(expenseOf(db, insert(db, 'expense', { date: businessDate(db, now), category, amount, paid_from: paidFrom, note, at: now.toISOString() })));
}

export function correctExpense(db, id, body, now) {
  const reason = text(body.reason) ?? bad('Write why the expense is corrected.');
  if (reason.length > 60) bad('The reason can be at most 60 characters.');
  const old = expenseOf(db, id);
  if (!old) throw new Refusal(404, { message: 'This expense was not found.' });
  if (old.date !== businessDate(db, now)) bad('Only an expense of today can be corrected.');
  if (old.corrects_id !== null) bad('This line is a correction already.');
  if (one(db, 'SELECT id FROM expense WHERE corrects_id = ?', [id])) conflict('This expense was already corrected.');
  const shift = currentOf(db);
  const what = `Correction of expense: ${old.category} - ${reason}`;
  let drawer = old.paid_from === 'Till' && shift !== null && shift.opened_at <= old.at;
  if (drawer) move(db, shift, 'In', old.amount, what, now);
  else if (old.paid_from === 'Till') drawer = noteExpense(db, 'in', old.amount, what, now, old.at);
  insert(db, 'expense', { date: old.date, category: old.category, amount: -old.amount, paid_from: old.paid_from, note: `Correction: ${reason}`, at: now.toISOString(), corrects_id: id });
  return body.expense ? addExpense(db, body.expense, now, drawer || old.paid_from === 'Other') : null;
}
