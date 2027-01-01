// OFFA6: the sales and GST reports of the phone and their files (Excel, Tally, GSTR-1), with the fields, sums and texts of SalesReports.cs,
// GstReports.cs and TallyExport.cs. server-day.json holds what the server answered; reports.test.js compares every field and every line.
import { bad } from './refuse.js';
import { divide, rupees, taxSummary } from './money.js';
import { businessDate, indiaHour, isDate, store } from './shop.js';
import { sum } from './till.js';
import { billsBetween, groupBy, itemsSold, moneyOf, paidBy, taxRows } from './dayReport.js';
import { notesBetween } from './credit.js';
import { ratingsBetween } from './guestLinks.js';

const MOST_DAYS = 92;
const DAY = 86400000;
const isVoid = (b) => b.status === 'Void';
const live = (bills) => bills.filter((b) => !isVoid(b));
const total = (list, key) => rupees(sum(list, key));

export function range(db, { from, to }, now) {
  if (from && !isDate(from)) bad('Use from=YYYY-MM-DD.');
  if (to && !isDate(to)) bad('Use to=YYYY-MM-DD.');
  const start = from || to || businessDate(db, now);
  const end = to || start;
  if (end < start) bad('The end date is before the start date.');
  if ((Date.parse(end) - Date.parse(start)) / DAY + 1 > MOST_DAYS) bad(`Choose at most ${MOST_DAYS} days.`);
  return [start, end];
}

export function salesReport(db, query, now) {
  const [from, to] = range(db, query, now);
  const bills = live(billsBetween(db, from, to));
  const money = moneyOf(bills);
  const credit = notesBetween(db, from, to);
  const inside = "o.id IN (SELECT order_id FROM bill WHERE date >= ? AND date <= ? AND status <> 'Void')";
  const ordered = db.all(`SELECT i.quantity, i.quantity * i.price AS amount, i.open, c.name FROM orders o JOIN order_item i ON i.order_id = o.id
    LEFT JOIN item m ON m.id = i.item_id LEFT JOIN category c ON c.id = m.category_id WHERE ${inside} ORDER BY i.id`, [from, to]);
  const takenBy = new Map(db.all(`SELECT o.id, o.taken_by FROM orders o WHERE ${inside}`, [from, to]).map((o) => [o.id, o.taken_by]));
  const spent = groupBy(db.all('SELECT * FROM expense WHERE date >= ? AND date <= ? ORDER BY id', [from, to]), (e) => e.category)
    .map(([category, rows]) => ({ category, count: rows.length - 2 * rows.filter((e) => e.corrects_id !== null).length, amount: total(rows) }))
    .filter((e) => e.count > 0 || e.amount !== 0).sort((a, b) => b.amount - a.amount);
  const perGroup = (key) => groupBy(bills, key).map(([name, rows]) => [name, { bills: rows.length, total: total(rows, 'total') }]);
  return {
    from, to, billCount: bills.length, ...money, creditTotal: total(credit, 'total'), netSales: rupees(sum(bills, 'total') - sum(credit, 'total')),
    days: perGroup((b) => b.date).map(([date, x]) => ({ date, ...x })).sort((a, b) => (a.date < b.date ? -1 : 1)),
    items: itemsSold(bills),
    categories: groupBy(ordered, (l) => (l.open ? 'Open items' : l.name) || 'Other').map(([category, rows]) => ({ category, quantity: sum(rows, 'quantity'), amount: total(rows) }))
      .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category, 'en')),
    payments: paidBy(bills),
    hours: perGroup((b) => indiaHour(b.issued_at)).map(([hour, x]) => ({ hour, ...x })).sort((a, b) => a.hour - b.hour),
    staff: perGroup((b) => takenBy.get(b.order_id) ?? null).map(([name, x]) => ({ name, ...x })).sort((a, b) => b.total - a.total),
    taxSummary: taxRows(bills.filter((b) => b.tax_mode === 'Regular')), expenses: spent,
    expenseTotal: rupees(spent.reduce((all, e) => all + Math.round(e.amount * 100), 0)), ...ratingsBetween(db, from, to),
  };
}

// No tables on the phone, so no guests either; the page then says so.
export function guestReport(db, query, now) {
  const [from, to] = range(db, query, now);
  const bills = db.all("SELECT b.date, b.guests, b.total, o.type FROM bill b JOIN orders o ON o.id = b.order_id WHERE b.date >= ? AND b.date <= ? AND b.status <> 'Void' ORDER BY b.date, b.id", [from, to]);
  const counted = bills.filter((b) => b.guests > 0);
  const add = (list, key) => list.reduce((sum, b) => sum + b[key], 0);
  const row = (list) => ({ guests: add(list, 'guests'), total: rupees(add(list, 'total')), averagePerGuest: list.length ? rupees(divide(add(list, 'total'), add(list, 'guests'))) : 0 });
  const days = [...new Set(counted.map((b) => b.date))].map((date) => { const list = counted.filter((b) => b.date === date); return { date, bills: list.length, ...row(list) }; });
  return { from, to, dineInBills: bills.filter((b) => b.type === 'DineIn').length, billsWithGuests: counted.length, ...row(counted), days };
}

function gstOf(db, from, to) {
  const all = billsBetween(db, from, to);
  const gst = live(all).filter((b) => b.tax_mode === 'Regular');
  const allNotes = notesBetween(db, from, to);
  const lines = (id) => db.all('SELECT rate, amount, taxable, cgst, sgst, kind FROM bill_line WHERE bill_id = ? ORDER BY id', [id]);
  const notes = allNotes.filter((c) => c.tax_mode === 'Regular').map((c) => ({ ...c, lines: lines(c.bill_id) }));
  return { all, gst, business: gst.filter((b) => b.buyer_gstin), people: gst.filter((b) => !b.buyer_gstin), outside: live(all).filter((b) => b.outside_gst), allNotes, notes };
}

// Sales minus credit notes for each rate; a rate with only credit notes comes out below 0.
function netRows(sales, credits) {
  const [sold, back] = [sales, credits].map((list) => new Map(taxSummary(list.flatMap((b) => b.lines)).map((r) => [r.rate, r])));
  const of = (map, rate, key) => map.get(rate)?.[key] ?? 0;
  return [...new Set([...sold.keys(), ...back.keys()])].sort((a, b) => a - b).map((rate) => {
    const [taxableValue, cgst, sgst] = ['taxable', 'cgst', 'sgst'].map((key) => rupees(of(sold, rate, key) - of(back, rate, key)));
    return { taxRate: rate / 100, taxableValue, cgst, sgst };
  });
}

const buildGst = (db, from, to) => {
  const { all, gst, business, people, outside, allNotes, notes } = gstOf(db, from, to);
  const net = (key) => rupees(sum(gst, key) - sum(notes, key));
  const composition = live(all).filter((b) => b.tax_mode === 'Composition');
  const money = moneyOf(gst);
  return {
    from, to, gstin: store(db).gstin, gstBillCount: gst.length, taxableValue: money.taxableValue, cgst: money.cgst, sgst: money.sgst, total: money.total,
    byRate: taxRows(gst), b2cByRate: taxRows(people),
    b2b: business.map((b) => ({
      invoiceNumber: b.number, date: b.date, buyerGstin: b.buyer_gstin, buyerName: b.customer_name, taxableValue: rupees(b.taxable), cgst: rupees(b.cgst), sgst: rupees(b.sgst),
      total: rupees(b.total), rates: [...new Set(b.lines.map((l) => l.rate / 100))].sort((x, y) => x - y),
    })),
    creditNotes: notes.map((c) => ({
      number: c.number, date: c.date, billNumber: c.bill_number, buyerGstin: c.buyer_gstin, reason: c.reason, taxableValue: rupees(c.taxable), cgst: rupees(c.cgst), sgst: rupees(c.sgst), total: rupees(c.total),
    })),
    creditTaxableValue: total(notes, 'taxable'), creditCgst: total(notes, 'cgst'), creditSgst: total(notes, 'sgst'), netTaxableValue: net('taxable'), netCgst: net('cgst'), netSgst: net('sgst'),
    outsideGstBillCount: outside.length, outsideGstTotal: total(outside, 'total'), compositionBillCount: composition.length, compositionTotal: total(composition, 'total'),
    documents: [
      ...(all.length ? [{ kind: 'Invoices', first: all[0].number, last: all.at(-1).number, issued: all.length, cancelled: all.filter(isVoid).length }] : []),
      ...(allNotes.length ? [{ kind: 'Credit notes', first: allNotes[0].number, last: allNotes.at(-1).number, issued: allNotes.length, cancelled: 0 }] : []),
    ],
  };
};
export const gstReport = (db, query, now) => buildGst(db, ...range(db, query, now));

// Files. install.js gives them to Android, which asks where they go (WhatsApp, mail, Google Drive). A name that starts like a formula stays text.
const money2 = (value) => (value === 0 ? 0 : value).toFixed(2);
function cell(value) {
  if (!value) return '';
  const safe = '=+-@'.includes(value[0]) ? `'${value}` : value;
  return /[,"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
const csv = (file, rows) => ({ file, type: 'text/csv', text: `\ufeff${rows.map((r) => `${r.join(',')}\r\n`).join('')}` });

export function salesCsv(db, query, now) {
  const r = salesReport(db, query, now);
  const row = (section, name, count, amount) => [section, cell(name), count, money2(amount)];
  return csv(`sales-${r.from}-to-${r.to}.csv`, [['Section', 'Name', 'Count', 'Amount'], row('Total', 'Bills', r.billCount, r.total), row('Total', 'Net sales', r.billCount, r.netSales),
    ...r.days.map((d) => row('Day', d.date, d.bills, d.total)), ...r.categories.map((c) => row('Category', c.category, c.quantity, c.amount)),
    ...r.items.map((i) => row('Item', i.itemName, i.quantity, i.amount)), ...r.payments.map((p) => row('Payment', p.method, p.count, p.amount)),
    ...r.hours.map((h) => row('Hour', `${String(h.hour).padStart(2, '0')}:00`, h.bills, h.total)), ...r.staff.map((s) => row('Staff', s.name ?? 'Not recorded', s.bills, s.total)),
    ...r.expenses.map((e) => row('Expense', e.category, e.count, e.amount))]);
}

export function gstCsv(db, query, now) {
  const [from, to] = range(db, query, now);
  return csv(`gst-bills-${from}-to-${to}.csv`, [['Invoice', 'Date', 'Status', 'Customer', 'Taxable value', 'CGST', 'SGST', 'Round off', 'Total'],
    ...billsBetween(db, from, to).map((b) => [cell(b.number), b.date, b.status, cell(b.customer_name), ...['taxable', 'cgst', 'sgst', 'round_off', 'total'].map((k) => money2(rupees(b[k])))])]);
}

function monthOf({ month }) {
  if (!/^\d{4}-\d{2}$/.test(month ?? '') || !isDate(`${month}-01`)) bad('Use month=YYYY-MM.');
  const [year, number] = month.split('-').map(Number);
  return [`${month}-01`, new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10)];
}

export function gstr1Csv(db, query) {
  const r = buildGst(db, ...monthOf(query));
  const tax = (x) => [x.taxableValue, x.cgst, x.sgst].map(money2);
  const all = (x) => money2(rupees(Math.round((x.taxableValue + x.cgst + x.sgst) * 100)));
  const net = { taxableValue: r.netTaxableValue, cgst: r.netCgst, sgst: r.netSgst };
  return csv(`gstr1-${query.month}.csv`, [['Section', 'Number', 'Date', 'Customer GSTIN', 'Customer', 'Rate', 'Taxable value', 'CGST', 'SGST', 'Total'],
    ...r.b2b.map((b) => ['B2B', cell(b.invoiceNumber), b.date, cell(b.buyerGstin), cell(b.buyerName), b.rates.join(' '), ...tax(b), money2(b.total)]),
    ...r.b2cByRate.map((t) => ['B2C', '', '', '', '', t.taxRate, ...tax(t), all(t)]),
    ...r.creditNotes.map((n) => ['Credit note', cell(n.number), n.date, cell(n.buyerGstin), '', '', ...[n.taxableValue, n.cgst, n.sgst, n.total].map((x) => money2(-x))]),
    ...(r.outsideGstBillCount ? [['Outside GST', '', '', '', '', '', '0.00', '0.00', '0.00', money2(r.outsideGstTotal)]] : []),
    ['Net', '', '', '', '', '', ...tax(net), all(net)]]);
}

// The layout of the GST offline tool. The accountant checks the file before filing; this app never signs in anywhere and files nothing.
export function gstr1Json(db, query) {
  const [from, to] = monthOf(query);
  const { gstin } = store(db);
  if (!gstin) bad('Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.');
  const { all, gst, business, people, outside, allNotes, notes } = gstOf(db, from, to);
  const pos = gstin.slice(0, 2);
  const day = (date) => date.split('-').reverse().join('-');
  const itms = (b) => taxRows([b]).map((r, i) => ({ num: i + 1, itm_det: { txval: r.taxableValue, rt: r.taxRate, camt: r.cgst, samt: r.sgst, csamt: 0 } }));
  const cancel = all.filter(isVoid).length;
  const answer = {
    gstin, fp: `${from.slice(5, 7)}${from.slice(0, 4)}`,
    b2b: groupBy(business, (b) => b.buyer_gstin).sort(([a], [b]) => (a < b ? -1 : 1)).map(([ctin, rows]) => ({
      ctin, inv: rows.map((b) => ({ inum: b.number, idt: day(b.date), val: rupees(b.total), pos, rchrg: 'N', inv_typ: 'R', itms: itms(b) })),
    })),
    b2cs: netRows(people, notes.filter((c) => !c.buyer_gstin)).map((r) => ({ sply_ty: 'INTRA', pos, typ: 'OE', rt: r.taxRate, txval: r.taxableValue, camt: r.cgst, samt: r.sgst, csamt: 0 })),
    cdnr: groupBy(notes.filter((c) => c.buyer_gstin), (c) => c.buyer_gstin).sort(([a], [b]) => (a < b ? -1 : 1)).map(([ctin, rows]) => ({
      ctin, nt: rows.map((c) => ({ ntty: 'C', nt_num: c.number, nt_dt: day(c.date), val: rupees(c.total), pos, rchrg: 'N', inv_typ: 'R', itms: itms(c) })),
    })),
    hsn: { data: netRows(gst, notes).map((r, i) => ({ num: i + 1, hsn_sc: '996331', desc: 'Restaurant service', uqc: 'NA', qty: 0, rt: r.taxRate, txval: r.taxableValue, iamt: 0, camt: r.cgst, samt: r.sgst, csamt: 0 })) },
    nil: { inv: [{ sply_ty: 'INTRAB2C', expt_amt: 0, nil_amt: 0, ngsup_amt: total(outside, 'total') }] },
    doc_issue: { doc_det: [
      ...(all.length ? [{ doc_num: 1, docs: [{ num: 1, from: all[0].number, to: all.at(-1).number, totnum: all.length, cancel, net_issue: all.length - cancel }] }] : []),
      ...(allNotes.length ? [{ doc_num: 5, docs: [{ num: 1, from: allNotes[0].number, to: allNotes.at(-1).number, totnum: allNotes.length, cancel: 0, net_issue: allNotes.length }] }] : []),
    ] },
  };
  return { file: `gstr1-${query.month}.json`, type: 'application/json', text: JSON.stringify(answer) };
}

const xml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Tally: a debit is ISDEEMEDPOSITIVE Yes with an amount below 0.
function voucher(type, date, number, words, entries) {
  return [`          <VOUCHER VCHTYPE="${type}" ACTION="Create">`, `            <DATE>${date.replaceAll('-', '')}</DATE>`, `            <VOUCHERTYPENAME>${type}</VOUCHERTYPENAME>`,
    `            <VOUCHERNUMBER>${number}</VOUCHERNUMBER>`, `            <NARRATION>${xml(words)}</NARRATION>`,
    ...entries.filter(([, credit]) => credit !== 0).flatMap(([ledger, credit]) => ['            <ALLLEDGERENTRIES.LIST>', `              <LEDGERNAME>${ledger}</LEDGERNAME>`,
      `              <ISDEEMEDPOSITIVE>${credit < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`, `              <AMOUNT>${money2(rupees(credit))}</AMOUNT>`, '            </ALLLEDGERENTRIES.LIST>']),
    '          </VOUCHER>'];
}

// One sales voucher a day.
function salesVoucher([date, bills]) {
  const paid = (method) => sum(bills.flatMap((b) => b.payments).filter((p) => p.method === method));
  const [cash, upi, waived, points, advance] = ['Cash', 'Upi', 'Waived', 'Points', 'Advance'].map(paid);
  const [all, cgst, sgst, roundOff] = ['total', 'cgst', 'sgst', 'round_off'].map((key) => sum(bills, key));
  const numbers = bills.map((b) => b.number).sort();
  return voucher('Sales', date, `POS-${date.replaceAll('-', '')}`, `POS sales of ${date.split('-').reverse().join('-')}: ${bills.length} bills (${numbers[0]} to ${numbers.at(-1)})`,
    [['Cash', -cash], ['UPI Collections', -upi], ['POS Unpaid Bills', -(all - cash - upi - waived - points - advance)], ['Sales', all - cgst - sgst - roundOff], ['Output CGST', cgst],
      ['Output SGST', sgst], ['Round Off', roundOff], ['Round Off', -waived], ['Loyalty Points Redeemed', -points], ['Customer Advances', -advance]]);
}

// A credit note turns its bill round: the money given back, and what was never paid, on the other side.
const creditVoucher = (c) => voucher('Credit Note', c.date, c.number, `Credit note ${c.number} for bill ${c.bill_number}: ${c.reason}`,
  [['Sales', -(c.total - c.cgst - c.sgst - c.round_off)], ['Output CGST', -c.cgst], ['Output SGST', -c.sgst], ['Round Off', -c.round_off],
    [c.refund_method === 'Upi' ? 'UPI Collections' : 'Cash', c.refund], ['POS Unpaid Bills', c.total - c.refund]]);

export function tallyXml(db, query, now) {
  const [from, to] = range(db, query, now);
  const vouchers = groupBy(live(billsBetween(db, from, to)), (b) => b.date).sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(salesVoucher).concat(notesBetween(db, from, to).flatMap(creditVoucher));
  const lines = ['<ENVELOPE>', '  <HEADER>', '    <TALLYREQUEST>Import Data</TALLYREQUEST>', '  </HEADER>', '  <BODY>', '    <IMPORTDATA>', '      <REQUESTDESC>',
    '        <REPORTNAME>Vouchers</REPORTNAME>', '      </REQUESTDESC>', '      <REQUESTDATA>',
    ...(vouchers.length ? ['        <TALLYMESSAGE>', ...vouchers, '        </TALLYMESSAGE>'] : ['        <TALLYMESSAGE />']),
    '      </REQUESTDATA>', '    </IMPORTDATA>', '  </BODY>', '</ENVELOPE>'];
  return { file: `tally-sales-${from}-to-${to}.xml`, type: 'application/xml', text: `<?xml version="1.0" encoding="utf-8"?>\r\n${lines.join('\n')}` };
}
