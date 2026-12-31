// OFFA14a: a credit note cancels a whole bill of an earlier day (a bill of today is voided). Its own numbers without gaps (CN/26-27/000001), counted
// on the day it is made. Rules and messages of Modules/Billing/CreditNoteService.cs; tips as in Tips.cs. The sums are those of the bill.
import { bad, checkFields, conflict, missing, text } from './refuse.js';
import { insert, next, one } from './store.js';
import { paise, rupees } from './money.js';
import { billing, businessDate, isDate } from './shop.js';
import { approver } from './staff.js';
import { billDto, billNumber, billOf, yearOf } from './bills.js';
import { currentOf, move, sum } from './till.js';
import { takeBack } from './guests.js';
import { returnForOrder } from './stock.js';

const METHODS = ['Cash', 'Upi'];
const methodOf = (value) => METHODS.find((m) => m.toLowerCase() === String(value ?? '').toLowerCase());
const NOTE = `SELECT c.*, b.number AS bill_number, b.tax_mode, b.taxable, b.cgst, b.sgst, b.round_off, b.total, b.buyer_gstin
  FROM credit_note c JOIN bill b ON b.id = c.bill_id`;

export const creditedAt = (db, billId) => one(db, 'SELECT at FROM credit_note WHERE bill_id = ?', [billId])?.at ?? null;
export const notCredited = (db, billId, refuse = bad, words = 'This bill has a credit note.') => { if (creditedAt(db, billId)) refuse(words); };
export const notesBetween = (db, from, to) => db.all(`${NOTE} WHERE c.date >= ? AND c.date <= ? ORDER BY c.id`, [from, to]);

const refund = (c) => ({ refundMethod: c.refund_method, refundAmount: rupees(c.refund) });
export const noteRow = (c) => ({ id: c.id, number: c.number, billId: c.bill_id, billNumber: c.bill_number, total: rupees(c.total), reason: c.reason, ...refund(c) });

export function creditNote(db, id) {
  const c = one(db, `${NOTE} WHERE c.id = ?`, [id]) ?? missing();
  return {
    id: c.id, number: c.number, issuedAt: c.at, businessDate: c.date, reason: c.reason, taxableValue: rupees(c.taxable), cgst: rupees(c.cgst), sgst: rupees(c.sgst),
    roundOff: rupees(c.round_off), total: rupees(c.total), ...refund(c), approvedBy: c.approved_by, bill: billDto(db, billOf(db, c.bill_id)),
  };
}

export function creditNotesOf(db, date, now) {
  if (date && !isDate(date)) checkFields({ date: ['Use the date format yyyy-MM-dd.'] });
  const day = date || businessDate(db, now);
  return notesBetween(db, day, day).map(noteRow);
}

export function addCreditNote(db, id, body, now) {
  const approvedBy = approver(db, body, now);
  const bill = billOf(db, id);
  if (bill.version !== body.version) conflict('This bill was changed on another screen.');
  if (bill.status === 'Void') bad('This bill is void.');
  notCredited(db, id, conflict, 'This bill already has a credit note.');
  const today = businessDate(db, now);
  if (bill.date >= today) bad('This bill is from today. Void it instead.');
  const reason = text(body.reason) ?? bad('Give a reason for the credit note.');
  if (reason.length > 200) bad('The reason can be at most 200 characters.');
  // Points come back as points; only money is given back.
  const paid = sum(db.all("SELECT amount FROM payment WHERE bill_id = ? AND method <> 'Points'", [id]));
  const method = paid > 0 ? methodOf(body.refundMethod) ?? bad('Choose how the money is given back: Cash or UPI.') : null;
  const year = yearOf(today);
  // The same letter as the bills after a lost phone (backup.js), so that no number is given twice.
  const series = billing(db).series ?? '';
  const number = billNumber(`CN${series}`, year, next(db, `credit-${year}-${series}`));
  const note = insert(db, 'credit_note', { bill_id: id, number, date: today, at: now.toISOString(), reason, refund_method: method, refund: paid, approved_by: approvedBy });
  db.run('UPDATE bill SET version = version + 1 WHERE id = ?', [id]);
  takeBack(db, bill, now);
  returnForOrder(db, bill.order_id, `Credit note, bill ${bill.number}`, now);
  const shift = method === 'Cash' ? currentOf(db) : null;
  if (shift) move(db, shift, 'Out', paid, `Refund ${number}`, now);
  return creditNote(db, note);
}

// ---- tips: beside the bill, never in its total or GST ----
const tipDto = (t) => ({ id: t.id, billId: t.bill_id, tokenNumber: t.token, method: t.method, amount: rupees(t.amount), waiterName: t.waiter, receivedAt: t.at });

export function addTip(db, billId, body, now) {
  const bill = billOf(db, billId);
  if (bill.status === 'Void') bad('This bill is void.');
  const method = methodOf(body.method) ?? bad('Choose Cash or UPI.');
  const amount = paise(body.amount);
  if (!(amount > 0 && amount <= 10000000)) bad('Enter a tip above 0, up to 1,00,000.');
  const waiter = text(body.waiterName) ?? text(one(db, 'SELECT taken_by FROM orders WHERE id = ?', [bill.order_id])?.taken_by) ?? 'Shared';
  if (waiter.length > 100) bad('The waiter name can be at most 100 characters.');
  const id = insert(db, 'tip', { bill_id: billId, token: bill.token, date: bill.date, method, amount, waiter, at: now.toISOString() });
  // A cash tip lies in the drawer, so the drawer expects it.
  const shift = method === 'Cash' ? currentOf(db) : null;
  if (shift) move(db, shift, 'In', amount, `Tip for ${waiter} (token ${bill.token})`, now);
  return tipDto(one(db, 'SELECT * FROM tip WHERE id = ?', [id]));
}

const tipsOf = (db, date) => db.all('SELECT * FROM tip WHERE date = ? ORDER BY at, id', [date]);
export const tipTotal = (db, date) => rupees(sum(tipsOf(db, date)));
export function tipReport(db, date, now) {
  if (date && !isDate(date)) bad('Use date=YYYY-MM-DD.');
  const day = date || businessDate(db, now);
  const tips = tipsOf(db, day);
  const waiters = [...new Set(tips.map((t) => t.waiter))].map((waiterName) => {
    const mine = tips.filter((t) => t.waiter === waiterName);
    return { waiterName, count: mine.length, amount: rupees(sum(mine)), cash: rupees(sum(mine.filter((t) => t.method === 'Cash'))) };
  }).sort((a, b) => b.amount - a.amount);
  return { businessDate: day, total: rupees(sum(tips)), waiters, tips: tips.map(tipDto) };
}
