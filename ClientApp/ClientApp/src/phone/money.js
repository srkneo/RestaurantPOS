// OFFA1a (owner, 28 Dec 2026): the POS on one Android phone without a server. Bill money exactly as Modules/Billing/BillCalculator.cs works
// it out: every amount here is a whole number of paise and a tax rate a whole number of hundredths (5% = 500), so nothing is lost in
// fractions. money-cases.json holds the same bills for both; PhoneMoneyCasesTests.cs and money.test.js fail when the two differ.

const refuse = (message) => { throw new RangeError(message); };

// a / b, rounded half away from zero. BigInt, because paise times paise can be more than a number holds exactly.
export function divide(a, b) {
  const n = BigInt(a);
  const d = BigInt(b);
  const half = (2n * (n < 0n ? -n : n) + d) / (2n * d);
  return Number(n < 0n ? -half : half);
}

export const paise = (rupees) => {
  const n = Number(rupees);
  if (!Number.isFinite(n)) return NaN;
  // 1.005 is 1.00499999 in a computer; the text of the number says what was typed.
  const [, sign, whole, part = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(plain(n)) ?? [];
  const value = Number(whole) * 100 + divide(BigInt((part + '000').slice(0, Math.max(3, part.length))), 10n ** BigInt(Math.max(3, part.length) - 2));
  return sign && value ? -value : value;
};
const plain = (n) => (/e/i.test(String(n)) ? n.toFixed(12) : String(n));
export const rupees = (p) => p / 100;
export const wholeRupees = (p) => divide(p, 100) * 100;

// Each line gets its share of the discount by amount, rounded down; the paise left over go one each to the lines that lost most.
export function shareDiscount(amounts, discount) {
  const total = amounts.reduce((sum, a) => sum + a, 0);
  if (!discount || !total) return amounts.map(() => 0);
  const exact = amounts.map((a) => BigInt(discount) * BigInt(a));
  const shares = exact.map((x) => Number(x / BigInt(total)));
  const lost = exact.map((x) => x % BigInt(total));
  const order = amounts.map((_, i) => i).sort((a, b) => (lost[a] === lost[b] ? amounts[b] - amounts[a] || a - b : lost[a] > lost[b] ? -1 : 1));
  const left = discount - shares.reduce((sum, s) => sum + s, 0);
  for (let k = 0; k < left; k += 1) shares[order[k % order.length]] += 1;
  return shares;
}

function taxOf(net, rate, regular, included) {
  if (!regular || rate <= 0) return { taxable: net, cgst: 0, sgst: 0 };
  const base = included ? divide(BigInt(net) * 10000n, 10000 + rate) : net;
  const half = divide(BigInt(base) * BigInt(rate), 20000);
  return { taxable: included ? net - 2 * half : net, cgst: half, sgst: half };
}

const sum = (list, key) => list.reduce((total, x) => total + x[key], 0);
function totals(rows) {
  const taxable = sum(rows, 'taxable');
  const cgst = sum(rows, 'cgst');
  const sgst = sum(rows, 'sgst');
  const total = wholeRupees(taxable + cgst + sgst);
  return { taxable, cgst, sgst, roundOff: total - taxable - cgst - sgst, total };
}

// lines: [{ name, quantity, price, rate }]; taxMode: Regular, Composition or None; charges: [{ kind, name, amount }] after the discount,
// taxed at the highest rate of the bill. offers: paise off each line first (buy one get one); discountOn: which lines share the discount (one category).
export function workOutBill({ lines, taxMode, included, discount = 0, charges = [], offers = null, discountOn = null }) {
  if (!lines.length) refuse('A bill needs at least one item.');
  const amounts = lines.map((l) => l.quantity * l.price);
  const itemsTotal = amounts.reduce((a, b) => a + b, 0);
  const left = amounts.map((a, i) => a - (offers?.[i] ?? 0));
  if (left.some((a, i) => a < 0 || a > amounts[i])) refuse('An offer must be between 0 and its line.');
  const base = left.map((a, i) => (discountOn && !discountOn[i] ? 0 : a));
  if (discount < 0 || discount > base.reduce((a, b) => a + b, 0)) refuse('The discount must be between 0 and the items total.');
  const regular = taxMode === 'Regular';
  const shares = shareDiscount(base, discount);
  const rows = lines.map((l, i) => ({ ...l, amount: amounts[i], discount: amounts[i] - left[i] + shares[i], ...(offers && { offer: offers[i] }), ...taxOf(left[i] - shares[i], l.rate, regular, included) }));
  const highest = regular ? Math.max(0, ...lines.map((l) => l.rate)) : 0;
  const extra = charges.filter((c) => c.amount !== 0).map((c) => {
    if (c.amount < 0) refuse('A charge cannot be below 0.');
    return { name: c.name, kind: c.kind, quantity: 1, price: c.amount, rate: highest, amount: c.amount, discount: 0, ...taxOf(c.amount, highest, regular, included) };
  });
  return { lines: rows, charges: extra, itemsTotal, discount, ...totals([...rows, ...extra]) };
}

export function taxSummary(rows) {
  const rates = [...new Set(rows.map((r) => r.rate))].sort((a, b) => a - b);
  return rates.map((rate) => { const mine = rows.filter((r) => r.rate === rate); return { rate, taxable: sum(mine, 'taxable'), cgst: sum(mine, 'cgst'), sgst: sum(mine, 'sgst') }; });
}
