// OFFA5: the end-of-day (Z) report of the phone, with the fields and sums of DayCloseService.DayReport.
import { advanceTaken } from './advance.js';
import { checkFields } from './refuse.js';
import { rupees, taxSummary } from './money.js';
import { businessDate, isDate, store } from './shop.js';
import { shiftsOf, sum } from './till.js';
import { dueOfDay } from './khata.js';
import { ratingsBetween } from './guestLinks.js';
import { noteRow, notesBetween, tipTotal } from './credit.js';

const byText = (a, b) => a.localeCompare(b, 'en');

// The bills of these days with their lines and payments, in the order of the bill numbers.
export function billsBetween(db, from, to) {
  const bills = db.all(`SELECT id, order_id, number, date, issued_at, status, tax_mode, outside_gst, items_total, discount, taxable, cgst, sgst, round_off, total,
    customer_name, buyer_gstin, void_reason, free_value, bogo_value FROM bill WHERE date >= ? AND date <= ? ORDER BY id`, [from, to]);
  const inside = 'bill_id IN (SELECT id FROM bill WHERE date >= ? AND date <= ?)';
  const group = (rows) => new Map(groupBy(rows, (r) => r.bill_id));
  const lines = group(db.all(`SELECT bill_id, name, quantity, rate, amount, taxable, cgst, sgst, kind FROM bill_line WHERE ${inside} ORDER BY id`, [from, to]));
  const payments = group(db.all(`SELECT bill_id, method, amount FROM payment WHERE ${inside} ORDER BY id`, [from, to]));
  return bills.map((b) => ({ ...b, lines: lines.get(b.id) ?? [], payments: payments.get(b.id) ?? [] }));
}

// Groups in the order they come: groupBy([..], key) -> [[key, rows], ..].
export function groupBy(list, key) {
  const groups = new Map();
  list.forEach((x) => { const k = key(x); if (groups.has(k)) groups.get(k).push(x); else groups.set(k, [x]); });
  return [...groups];
}

export const moneyOf = (bills) => ({
  itemsTotal: rupees(sum(bills, 'items_total')), discount: rupees(sum(bills, 'discount')), taxableValue: rupees(sum(bills, 'taxable')),
  cgst: rupees(sum(bills, 'cgst')), sgst: rupees(sum(bills, 'sgst')), total: rupees(sum(bills, 'total')),
});

export const itemsSold = (bills) => groupBy(bills.flatMap((b) => b.lines).filter((l) => l.kind === null), (l) => l.name)
  .map(([itemName, rows]) => ({ itemName, quantity: sum(rows, 'quantity'), amount: rupees(sum(rows)) }))
  .sort((a, b) => b.amount - a.amount || byText(a.itemName, b.itemName));

export const paidBy = (bills) => ['Cash', 'Upi', 'Waived', 'Points', 'Advance'].map((method) => {
  const mine = bills.flatMap((b) => b.payments).filter((p) => p.method === method);
  return { method, count: mine.length, amount: rupees(sum(mine)) };
}).filter((p) => ['Cash', 'Upi'].includes(p.method) || p.count > 0);

export const taxRows = (bills) => taxSummary(bills.flatMap((b) => b.lines)).map((r) => ({ taxRate: r.rate / 100, taxableValue: rupees(r.taxable), cgst: rupees(r.cgst), sgst: rupees(r.sgst) }));

export function dayReport(db, day, now) {
  if (day && !isDate(day)) checkFields({ date: ['Use the date format yyyy-MM-dd.'] });
  const date = day || businessDate(db, now);
  const shop = store(db);
  const all = billsBetween(db, date, date);
  const bills = all.filter((b) => b.status !== 'Void');
  const voided = all.filter((b) => b.status === 'Void');
  const unpaid = bills.filter((b) => b.status !== 'Paid');
  const money = moneyOf(bills);
  const received = sum(bills.flatMap((b) => b.payments));
  const charge = (kind) => rupees(sum(bills.flatMap((b) => b.lines).filter((l) => l.kind === kind)));
  const spent = db.all('SELECT * FROM expense WHERE date = ?', [date]);
  const notes = notesBetween(db, date, date);
  return {
    businessDate: date, restaurantName: shop.restaurantName, outletName: shop.outletName, gstin: shop.gstin, generatedAt: now.toISOString(),
    firstInvoice: all[0]?.number ?? null, lastInvoice: all.at(-1)?.number ?? null, billCount: bills.length, ...money, roundOff: rupees(sum(bills, 'round_off')),
    payments: paidBy(bills), amountReceived: rupees(received), unpaidCount: unpaid.length,
    amountDue: rupees(unpaid.reduce((total, b) => total + Math.max(b.total - sum(b.payments), 0), 0)),
    taxSummary: taxRows(bills.filter((b) => b.tax_mode === 'Regular')), items: itemsSold(bills),
    voidCount: voided.length, voidTotal: rupees(sum(voided, 'total')), voidedBills: voided.map((b) => ({ id: b.id, invoiceNumber: b.number, total: rupees(b.total), reason: b.void_reason })),
    shifts: shiftsOf(db, date, now), creditNotes: notes.map(noteRow), creditTaxable: rupees(sum(notes, 'taxable')), creditCgst: rupees(sum(notes, 'cgst')),
    creditSgst: rupees(sum(notes, 'sgst')), creditTotal: rupees(sum(notes, 'total')), netSales: rupees(sum(bills, 'total') - sum(notes, 'total')), tipTotal: tipTotal(db, date),
    expenseTotal: rupees(sum(spent)), expenseFromTill: rupees(sum(spent.filter((e) => e.paid_from === 'Till'))), ...ratingsBetween(db, date, date),
    packingCharges: charge('Packing'), deliveryCharges: charge('Delivery'), complimentaryValue: rupees(sum(bills, 'free_value')), buyOneGetOneValue: rupees(sum(bills, 'bogo_value')), ...dueOfDay(db, date), advanceReceived: advanceTaken(db, date),
  };
}
