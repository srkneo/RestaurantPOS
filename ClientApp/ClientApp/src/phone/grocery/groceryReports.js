// OFFA19b: the reports of a grocery shop: sales with GST by rate and HSN, the value of the stock, wastage, and what each cashier did. The same numbers as
// Modules/Retail (RetailReports, RetailWastage, RetailVoids).
import { bad } from '../refuse.js';
import { divide, rupees } from '../money.js';
import { businessDate } from '../shop.js';
import { voidDto } from './counter.js';
import { splitTax } from './returns.js';
import { cell, range } from './ranges.js';
import { PICK, REASONS, worth } from './shelfStock.js';

const sum = (list, key) => list.reduce((total, x) => total + x[key], 0);
const two = (value) => value.toFixed(2);
const inRange = 'at >= ? AND at < ?';

export function salesReport(db, query, now) {
  const r = range(db, query, now);
  const sales = db.all("SELECT * FROM g_sale WHERE status = 'paid' AND day BETWEEN ? AND ?", [r.from, r.to]);
  const lines = db.all("SELECT l.* FROM g_sale_line l JOIN g_sale s ON s.id = l.sale_id WHERE s.status = 'paid' AND s.day BETWEEN ? AND ?", [r.from, r.to]);
  const returns = db.all(`SELECT * FROM g_return WHERE ${inRange}`, [r.start, r.end]);
  const paid = db.all(`SELECT * FROM g_khata WHERE kind = 'payment' AND ${inRange}`, [r.start, r.end]);
  const taxes = new Map();
  const products = new Map();
  const tax = (l, taxable, t) => { const key = `${l.hsn ?? ''}|${l.rate}`; const row = taxes.get(key) ?? { hsn: l.hsn ?? '', rate: l.rate, taxable: 0, tax: 0 }; row.taxable += taxable; row.tax += t; taxes.set(key, row); };
  const product = (l, quantity, amount) => { const row = products.get(l.product_id) ?? { id: l.product_id, name: l.name, unit: l.unit, quantity: 0, amount: 0 }; row.quantity += quantity; row.amount += amount; products.set(l.product_id, row); };
  lines.forEach((l) => { tax(l, l.taxable, l.tax); product(l, l.quantity, l.taxable + l.tax); });
  returns.forEach((x) => {
    const sold = db.all('SELECT * FROM g_sale_line WHERE sale_id = ? ORDER BY id', [x.sale_id]);
    db.all('SELECT * FROM g_return_line WHERE return_id = ?', [x.id]).forEach((l) => {
      const line = sold[l.position - 1];
      const back = splitTax(l.amount, line);
      tax(line, -back.taxable, -back.tax);
      product(l, -l.quantity, -l.amount);
    });
  });
  const taxRow = (hsn, rate, taxable, t) => { const cgst = divide(t, 2); return { hsn: hsn || null, rate: rate / 100, taxable: rupees(taxable), cgst: rupees(cgst), sgst: rupees(t - cgst), tax: rupees(t), total: rupees(taxable + t) }; };
  const all = [...taxes.values()];
  const rates = [...new Set(all.map((x) => x.rate))].sort((a, b) => a - b);
  const back = (refund) => sum(returns.filter((x) => x.refund === refund), 'amount');
  const khata = (mode) => sum(paid.filter((x) => x.mode === mode), 'amount');
  const [total, cash, upi] = [sum(sales, 'total'), sum(sales, 'cash') - sum(sales, 'change'), sum(sales, 'upi')];
  const returned = sum(returns, 'amount');
  const [returnCash, returnUpi, paidCash, paidUpi] = [back('cash'), back('upi'), khata('cash'), khata('upi')];
  const dayOf = (at) => businessDate(db, new Date(at));
  return {
    from: r.from, to: r.to, bills: sales.length, sales: rupees(total), discount: rupees(sum(sales, 'discount')), saving: rupees(sum(sales, 'saving')), cash: rupees(cash), upi: rupees(upi), khata: rupees(sum(sales, 'khata')),
    returnCount: returns.length, returns: rupees(returned), returnCash: rupees(returnCash), returnUpi: rupees(returnUpi), returnKhata: rupees(back('khata')), khataPaidCash: rupees(paidCash), khataPaidUpi: rupees(paidUpi),
    netSales: rupees(total - returned), cashIn: rupees(cash - returnCash + paidCash), upiIn: rupees(upi - returnUpi + paidUpi),
    byRate: rates.map((rate) => { const mine = all.filter((x) => x.rate === rate); return taxRow(null, rate, sum(mine, 'taxable'), sum(mine, 'tax')); }),
    byHsn: all.sort((a, b) => (a.hsn < b.hsn ? -1 : a.hsn > b.hsn ? 1 : a.rate - b.rate)).map((x) => taxRow(x.hsn, x.rate, x.taxable, x.tax)),
    days: r.days.map((date) => { const mine = sales.filter((s) => s.day === date); return { date, bills: mine.length, sales: rupees(sum(mine, 'total')), returns: rupees(sum(returns.filter((x) => dayOf(x.at) === date), 'amount')) }; }),
    topProducts: [...products.values()].filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount || (a.name < b.name ? -1 : 1)).slice(0, 10).map((p) => ({ productId: p.id, name: p.name, unit: p.unit, quantity: p.quantity / 1000, amount: rupees(p.amount) })),
  };
}
export function gstCsv(db, query, now) {
  const report = salesReport(db, query, now);
  const KEYS = ['taxable', 'cgst', 'sgst', 'tax', 'total'];
  const total = KEYS.map((key) => two(report.byHsn.reduce((all, x) => all + Math.round(x[key] * 100), 0) / 100));
  const rows = report.byHsn.map((x) => [x.hsn ?? 'No HSN', two(x.rate), ...KEYS.map((key) => two(x[key]))].join(','));
  return { file: `grocery-gst-${report.from}-to-${report.to}.csv`, type: 'text/csv', text: `${['HSN,GST rate,Taxable value,CGST,SGST,Total tax,Total', ...rows, `Total,,${total.join(',')}`].join('\n')}\n` };
}

export function stockValue(db) {
  const rows = db.all('SELECT p.cost, p.price, p.mrp, (SELECT SUM(quantity) FROM g_stock s WHERE s.product_id = p.id) AS q FROM g_product p WHERE p.active = 1').filter((p) => p.q > 0);
  const value = (key) => rupees(divide(rows.reduce((all, p) => all + BigInt(p.q) * BigInt(p[key] ?? 0), 0n), 1000));
  return { products: rows.length, noCost: rows.filter((p) => p.cost === null).length, costValue: value('cost'), sellingValue: value('price'), mrpValue: value('mrp') };
}

const LABEL = { expired: 'Expired', damaged: 'Damaged', lost: 'Lost or stolen', own: 'Own use', other: 'Other' };
export function wastage(db, query, now) {
  const r = range(db, query, now);
  const wanted = query.reason?.trim().toLowerCase();
  if (wanted && !REASONS.includes(wanted)) bad(PICK);
  const rows = db.all(`SELECT s.*, p.name, p.unit, p.cost FROM g_stock s JOIN g_product p ON p.id = s.product_id WHERE s.kind = 'damage' AND s.at >= ? AND s.at < ? ORDER BY s.id DESC`, [r.start, r.end])
    .map((m) => ({ ...m, reason: m.reason ?? 'other', quantity: -m.quantity, value: m.cost_value ?? (m.cost === null ? 0 : worth(m.cost, -m.quantity)) })).filter((m) => !wanted || m.reason === wanted);
  const top = new Map();
  rows.forEach((m) => { const t = top.get(m.product_id) ?? { productId: m.product_id, name: m.name, unit: m.unit, quantity: 0, value: 0 }; t.quantity += m.quantity; t.value += m.value; top.set(m.product_id, t); });
  return {
    from: r.from, to: r.to, count: rows.length, value: rupees(sum(rows, 'value')),
    byReason: REASONS.map((reason) => ({ reason, mine: rows.filter((m) => m.reason === reason) })).filter(({ mine }) => mine.length).map(({ reason, mine }) => ({ reason, count: mine.length, value: rupees(sum(mine, 'value')) })),
    topProducts: [...top.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'en')).slice(0, 10).map((t) => ({ ...t, quantity: t.quantity / 1000, value: rupees(t.value) })),
    rows: rows.slice(0, 500).map((m) => ({ id: m.id, createdAt: m.at, productId: m.product_id, name: m.name, unit: m.unit, quantity: m.quantity / 1000, reason: m.reason, note: m.note, value: rupees(m.value), by: m.who })),
  };
}
export function wastageCsv(db, query, now) {
  const report = wastage(db, query, now);
  const inIndia = (at) => new Date(Date.parse(at) + 5.5 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  const rows = [...report.rows].reverse().map((m) => [inIndia(m.createdAt), cell(m.name), m.quantity, m.unit, LABEL[m.reason], cell(m.note), two(m.value), cell(m.by)].join(','));
  return { file: `grocery-wastage-${report.from}-to-${report.to}.csv`, type: 'text/csv', text: `${['Date,Product,Quantity,Unit,Reason,Note,Value at cost,By', ...rows, `Total,,,,,,${two(report.value)},`].join('\n')}\n` };
}

export function voids(db, query, now) {
  const r = range(db, query, now);
  return db.all(`SELECT * FROM g_void WHERE ${inRange} ORDER BY at DESC, id DESC LIMIT 500`, [r.start, r.end]).map(voidDto);
}
export function cashiers(db, query, now) {
  const r = range(db, query, now);
  const sales = db.all("SELECT person, who, total, discount FROM g_sale WHERE status = 'paid' AND day BETWEEN ? AND ?", [r.from, r.to]);
  const returns = db.all(`SELECT person, who, amount FROM g_return WHERE ${inRange}`, [r.start, r.end]);
  const off = db.all(`SELECT person, who, amount FROM g_void WHERE ${inRange}`, [r.start, r.end]);
  const people = new Map([...returns, ...off, ...sales].map((x) => [x.person, x.who]));
  return [...people].map(([person, name]) => {
    const mine = (list) => list.filter((x) => x.person === person);
    const [sold, back, gone] = [mine(sales), mine(returns), mine(off)];
    return {
      userId: String(person), name, bills: sold.length, sales: rupees(sum(sold, 'total')), discounts: sold.filter((s) => s.discount > 0).length, discountAmount: rupees(sum(sold, 'discount')),
      returns: back.length, returnAmount: rupees(sum(back, 'amount')), voids: gone.length, voidAmount: rupees(sum(gone, 'amount')),
    };
  }).sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name, 'en'));
}
