// OFFA19b: goods that come back from a paid grocery bill. Every return is a credit note with its own number (CN/26-27/1), goes into the stock again and
// gives the money back in cash, by UPI or off the khata. The rules and messages of Modules/Retail (RetailReturns, RetailCreditNotes).
import { bad, Refusal, text } from '../refuse.js';
import { insert, one } from '../store.js';
import { divide, rupees } from '../money.js';
import { businessDate } from '../shop.js';
import { user } from '../staff.js';
import { isLoose, money } from './shelf.js';
import { yearOf, yearText } from './counter.js';
import { addMove, checkQuantity } from './shelfStock.js';
import { openShift } from './drawer.js';
import { owedBy } from './creditBook.js';
import { cell, range } from './ranges.js';

const sum = (list, key) => list.reduce((total, x) => total + x[key], 0);
const notFound = (message) => { throw new Refusal(404, { message }); };
const linesOf = (db, saleId) => db.all('SELECT * FROM g_sale_line WHERE sale_id = ? ORDER BY id', [saleId]).map((l, i) => ({ ...l, position: i + 1, net: l.taxable + l.tax }));
const returnLines = (db, id) => db.all('SELECT * FROM g_return_line WHERE return_id = ? ORDER BY position', [id]);
const returnsOf = (db, saleId) => db.all('SELECT * FROM g_return WHERE sale_id = ? ORDER BY id', [saleId]).map((r) => ({ ...r, lines: returnLines(db, r.id) }));

const dto = (r) => ({
  id: r.id, saleNumber: r.number, amount: rupees(r.amount), refund: r.refund, reason: r.reason, createdAt: r.at, createdBy: r.who,
  lines: r.lines.map((l) => ({ position: l.position, productId: l.product_id, name: l.name, unit: l.unit, quantity: l.quantity / 1000, amount: rupees(l.amount) })), creditNoteNo: r.credit_no,
});
const findBill = (db, number, year, now) => one(db, "SELECT * FROM g_sale WHERE number = ? AND year = ? AND status = 'paid'", [number, Number(year) || yearOf(db, now)]) ?? notFound('No paid grocery bill has this number at this shop.');
const givenBack = (returns, refund) => sum(returns.filter((r) => r.refund === refund), 'amount');
const goneOf = (returns, position) => { const mine = returns.flatMap((r) => r.lines).filter((l) => l.position === position); return { quantity: sum(mine, 'quantity'), amount: sum(mine, 'amount') }; };

export const returns = (db) => db.all('SELECT r.*, (SELECT COUNT(*) FROM g_return_line l WHERE l.return_id = r.id) AS n FROM g_return r ORDER BY at DESC, id DESC LIMIT 100')
  .map((r) => ({ id: r.id, saleNumber: r.number, amount: rupees(r.amount), refund: r.refund, reason: r.reason, lineCount: r.n, createdAt: r.at, createdBy: r.who, creditNoteNo: r.credit_no }));

export function billToReturn(db, number, { year }, now) {
  const s = findBill(db, number, year, now);
  const before = returnsOf(db, s.id);
  return {
    saleId: s.id, number, paidAt: s.paid_at, total: rupees(s.total), cash: rupees(s.cash), upi: rupees(s.upi), upiLeft: rupees(Math.max(0, s.upi - givenBack(before, 'upi'))),
    lines: linesOf(db, s.id).map((l) => {
      const { quantity: back } = goneOf(before, l.position);
      return { position: l.position, productId: l.product_id, name: l.name, unit: l.unit, quantity: l.quantity / 1000, returned: back / 1000, left: (l.quantity - back) / 1000, price: rupees(l.price), net: rupees(l.net) };
    }),
    returns: before.map(dto), khata: rupees(s.khata), khataLeft: rupees(Math.max(0, s.khata - givenBack(before, 'khata'))), billNo: s.bill_no, year: s.year,
  };
}

export function takeBack(db, number, { year }, body, now) {
  const s = findBill(db, number, year, now);
  const reason = text(body.reason) ?? bad('Say why the goods came back, for example damaged or wrong item.');
  if (reason.length > 80) bad('Keep the reason to 80 letters.');
  const refund = text(body.refund)?.toLowerCase();
  if (refund === 'khata' && s.khata <= 0) bad('This bill was not on khata, so give the money back in cash.');
  if (!['cash', 'upi', 'khata'].includes(refund)) bad('Choose how the money goes back: cash, UPI or khata.');
  if (refund === 'upi' && s.upi <= 0) bad('This bill was not paid by UPI, so give the money back in cash.');
  if (!body.lines?.length) bad('Pick at least one product to return.');
  const before = returnsOf(db, s.id);
  const sold = linesOf(db, s.id);
  const seen = new Set();
  const back = body.lines.map((item) => {
    const no = (message) => bad(`Line ${item.position}: ${message}`);
    const line = sold.find((l) => l.position === item.position) ?? no('this line is not on the bill.');
    if (seen.has(item.position)) no('this line is listed twice.');
    seen.add(item.position);
    if (item.quantity == null) no('type the quantity that came back.');
    let quantity;
    try { quantity = checkQuantity(item.quantity, line.unit, false); } catch (e) { if (e instanceof Refusal) no(e.body.message); throw e; }
    const gone = goneOf(before, line.position);
    const left = line.quantity - gone.quantity;
    if (quantity > left) no(`only ${isLoose(line.unit) ? left / 1000 : Math.trunc(left / 1000)} of ${line.name} can still be returned.`);
    // The last piece gives back what is left of the line, so no paisa is lost.
    return { line, quantity, amount: quantity === left ? line.net - gone.amount : divide(line.net * quantity, line.quantity) };
  });
  const amount = sum(back, 'amount');
  const room = (paid) => paid - givenBack(before, refund);
  if (refund === 'upi' && amount > room(s.upi)) bad(`Only ₹${money(Math.max(0, room(s.upi)))} of this bill was paid by UPI and not yet given back. Give the rest in cash.`);
  if (refund === 'khata') {
    if (amount > room(s.khata)) bad(`Only ₹${money(Math.max(0, room(s.khata)))} of this bill is on khata and not yet taken off. Give the rest in cash.`);
    const owes = owedBy(db, s.customer_id);
    if (amount > owes) bad(`The customer owes only ₹${money(Math.max(0, owes))} on khata now. Give the rest in cash.`);
  }
  const { id: person, name: who } = user(db);
  const at = now.toISOString();
  const thisYear = yearOf(db, now);
  const credit = (one(db, 'SELECT MAX(credit_number) AS n FROM g_return WHERE year = ?', [thisYear]).n ?? 0) + 1;
  const id = insert(db, 'g_return', { sale_id: s.id, number, amount, refund, reason, shift_id: openShift(db)?.id ?? null, year: thisYear, credit_number: credit, credit_no: `CN/${yearText(thisYear)}/${credit}`, at, person, who });
  back.forEach(({ line, quantity, amount: value }) => {
    insert(db, 'g_return_line', { return_id: id, position: line.position, product_id: line.product_id, name: line.name, unit: line.unit, quantity, amount: value });
    addMove(db, now, { product_id: line.product_id, kind: 'return', quantity, sale_id: s.id, note: `Bill ${number}: ${reason}`.slice(0, 80) });
  });
  if (refund === 'khata') insert(db, 'g_khata', { customer_id: s.customer_id, kind: 'return', amount, sale_id: s.id, note: `Return on bill ${number}`, at, who });
  return dto({ ...one(db, 'SELECT * FROM g_return WHERE id = ?', [id]), lines: returnLines(db, id) });
}

// The GST in what came back: the tax of the bill line in proportion.
export function splitTax(amount, line) {
  const paid = line ? line.taxable + line.tax : 0;
  const tax = paid > 0 ? divide(BigInt(amount) * BigInt(line.tax), paid) : 0;
  const cgst = divide(tax, 2);
  return { taxable: amount - tax, tax, cgst, sgst: tax - cgst };
}
function note(db, r) {
  const s = one(db, 'SELECT * FROM g_sale WHERE id = ?', [r.sale_id]);
  const sold = linesOf(db, s.id);
  const customer = s.customer_id === null ? null : one(db, 'SELECT * FROM g_customer WHERE id = ?', [s.customer_id]);
  const lines = returnLines(db, r.id).map((l) => { const line = sold.find((x) => x.position === l.position); return { l, line, ...splitTax(l.amount, line) }; });
  const rates = [...new Set(lines.map((x) => x.line.rate))].sort((a, b) => a - b);
  const three = (list) => ({ taxable: rupees(sum(list, 'taxable')), cgst: rupees(sum(list, 'cgst')), sgst: rupees(sum(list, 'sgst')) });
  return {
    id: r.id, creditNoteNo: r.credit_no, createdAt: r.at, billNo: s.bill_no, saleNumber: r.number, billDate: s.paid_at, customer: customer?.name ?? null, customerPhone: customer?.phone ?? null, refund: r.refund, reason: r.reason, createdBy: r.who,
    lines: lines.map((x) => ({ position: x.l.position, name: x.l.name, hsn: x.line.hsn, gstRate: x.line.rate / 100, unit: x.l.unit, quantity: x.l.quantity / 1000, ...three([x]), amount: rupees(x.l.amount) })),
    taxes: rates.map((rate) => ({ gstRate: rate / 100, ...three(lines.filter((x) => x.line.rate === rate)) })), ...three(lines), total: rupees(r.amount),
  };
}
export const creditNote = (db, id) => note(db, one(db, 'SELECT * FROM g_return WHERE id = ?', [id]) ?? notFound('No return has this number at this shop.'));

const HOW = { upi: 'UPI', khata: 'Khata', cash: 'Cash' };
export function creditNotesCsv(db, query, now) {
  const r = range(db, query, now);
  const notes = db.all('SELECT * FROM g_return WHERE at >= ? AND at < ? ORDER BY year, credit_number', [r.start, r.end]).map((x) => note(db, x));
  const day = (at) => businessDate(db, new Date(at));
  const two = (value) => value.toFixed(2);
  const rows = notes.flatMap((n) => n.taxes.map((t) => [cell(n.creditNoteNo), day(n.createdAt), cell(n.billNo), day(n.billDate), cell(n.customer), HOW[n.refund], t.gstRate, two(t.taxable), two(t.cgst), two(t.sgst), two(t.taxable + t.cgst + t.sgst), cell(n.reason)].join(',')));
  const total = (key) => two(notes.reduce((all, n) => all + Math.round(n[key] * 100), 0) / 100);
  const text_ = ['Credit note,Date,Bill,Bill date,Customer,Refund,GST rate,Taxable,CGST,SGST,Total,Reason', ...rows, `Total,,,,,,,${total('taxable')},${total('cgst')},${total('sgst')},${total('total')},`].join('\n');
  return { file: `grocery-credit-notes-${r.from}-to-${r.to}.csv`, type: 'text/csv', text: `${text_}\n` };
}
