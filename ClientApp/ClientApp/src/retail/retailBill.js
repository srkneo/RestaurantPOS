// RTL04 (Mahesh, 15 Dec 2026): grocery bill helpers for the counter screen. The server prices the bill again when it is
// paid (RetailPricing); these give the cashier the same totals while scanning.

export const isLoose = (unit) => unit === 'kg' || unit === 'litre';

export const money2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const qty3 = (value) => Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;

// "CODE", "3*CODE" or "0.750*SUG1": the quantity before a star, then the barcode, short code or name.
export function parseScan(text) {
  const raw = String(text ?? '').trim();
  const match = /^(\d+(?:\.\d{1,3})?)\s*\*\s*(.+)$/.exec(raw);
  if (match && Number(match[1]) > 0) return { quantity: Number(match[1]), code: match[2].trim() };
  return { quantity: 1, code: raw };
}

// The quantity problem for this product, or null. Pieces and packs are whole numbers; kg and litre up to 3 decimals.
export function quantityProblem(product, quantity) {
  const q = Number(quantity);
  if (!Number.isFinite(q) || q <= 0 || q > 9999) return 'retail.billing.badQty';
  // GAP03b: a pack says packs, a piece says pieces.
  if (!isLoose(product.unit) && !Number.isInteger(q)) return product.unit === 'pack' ? 'retail.billing.wholePacks' : 'retail.billing.wholeQty';
  if (qty3(q) !== q) return 'retail.billing.threeDecimals';
  return null;
}

// GAP03b (Mahesh, 15 Dec 2026): a scan of the same product again checks the line as it would be, so a line never
// passes 9999 on the screen only to be refused at Pay.
export function addProblem(lines, product, quantity) {
  const problem = quantityProblem(product, quantity);
  if (problem) return problem;
  const line = lines.find((l) => l.productId === product.id);
  return line ? quantityProblem(product, qty3(line.quantity + Number(quantity))) : null;
}

// Adds a scanned product: the same product again adds to its line, a new product goes on top of the list.
// P6-05b: a new line takes today's price (todayPrice, set when an owner's price rule lowers the selling price).
export function addLine(lines, product, quantity = 1) {
  const index = lines.findIndex((l) => l.productId === product.id);
  if (index >= 0) {
    const next = [...lines];
    next[index] = { ...next[index], quantity: qty3(next[index].quantity + quantity) };
    return next;
  }
  return [{
    productId: product.id, name: product.name, localName: product.localName ?? null, unit: product.unit,
    // GROCUI2: the code column of the till: the shop's short code, else the first barcode.
    code: product.shortCode || product.barcodes?.[0],
    mrp: Number(product.mrp), price: Number(product.todayPrice ?? product.sellingPrice), quantity: qty3(quantity),
  }, ...lines];
}

// RTL11c: less the line's offer saving when the counter has worked one out (withOffers in retailOffers.js).
export function lineTotal(line) {
  return money2(money2(line.price * line.quantity) - Number(line.offerSaving ?? 0));
}

export function discountOf(gross, discount) {
  if (!discount || gross <= 0) return 0;
  const amount = money2((gross * Number(discount.percent)) / 100);
  return discount.maxAmount != null && amount > Number(discount.maxAmount) ? Number(discount.maxAmount) : amount;
}

// The same totals the server works out: rounded to the rupee, "you saved" against the MRP.
// GAP03a/b (Mahesh, 15 Dec 2026): rounding up never takes the bill above the MRP total (RetailPricing.RoundBill).
export function roundBill(payable, mrpTotal) {
  const rounded = Math.round(payable);
  return rounded > payable && rounded > mrpTotal ? Math.floor(payable) : rounded;
}

export function billTotals(lines, discount) {
  const gross = money2(lines.reduce((sum, l) => sum + lineTotal(l), 0));
  const mrpTotal = money2(lines.reduce((sum, l) => sum + money2(l.mrp * l.quantity), 0));
  const off = discountOf(gross, discount);
  const payable = money2(gross - off);
  const total = roundBill(payable, mrpTotal);
  return {
    count: lines.length,
    gross,
    mrpTotal,
    discount: off,
    roundOff: money2(total - payable),
    total,
    saving: Math.max(0, money2(mrpTotal - total)),
  };
}

// Change from cash, or the problem with the amounts (UPI never more than the bill).
// RTL08e: khataText is the part put on the chosen customer's khata, up to what they can still take (available).
export function paymentCheck(total, cashText, upiText, khataText = '', available = 0) {
  const cash = String(cashText ?? '').trim() === '' ? 0 : Number(cashText);
  const upi = String(upiText ?? '').trim() === '' ? 0 : Number(upiText);
  const khata = String(khataText ?? '').trim() === '' ? 0 : Number(khataText);
  if (!Number.isFinite(cash) || !Number.isFinite(upi) || !Number.isFinite(khata) || cash < 0 || upi < 0 || khata < 0) return { problem: 'retail.billing.badAmount' };
  if (money2(khata) !== khata) return { problem: 'retail.billing.badAmount' };
  if (upi > total) return { problem: 'retail.billing.upiTooMuch' };
  if (khata > 0 && khata > money2(total - upi)) return { problem: 'retail.billing.khataTooMuch' };
  if (khata > available) return { problem: 'retail.billing.khataLimit', short: available };
  if (cash + upi + khata < total) return { problem: 'retail.billing.short', short: money2(total - cash - upi - khata) };
  // FIX04 (Mahesh, 15 Dec 2026): a bill with a khata part gives no change; short is the most cash that can be taken.
  if (khata > 0 && money2(cash + upi + khata - total) > 0) return { problem: 'retail.billing.khataNoChange', short: money2(Math.max(0, total - upi - khata)) };
  const paid = { cash, upi, change: money2(cash + upi + khata - total) };
  return khata > 0 ? { cash, upi, khata, change: paid.change } : paid;
}

// What is left of the bill after cash and UPI, as much as the customer can still take on khata.
export function restOnKhata(total, cashText, upiText, available) {
  const read = (text) => {
    const n = Number(String(text ?? '').trim() || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  return money2(Math.max(0, Math.min(available, total - read(cashText) - read(upiText))));
}

// Sent in the order they were scanned (the screen shows the newest on top), so the printed bill reads in scan order.
export const requestLines = (lines) => [...lines].reverse().map((l) => ({ productId: l.productId, quantity: l.quantity }));

// A held or paid bill from the server (scan order) back into cart lines, newest on top (prices are read again when it is paid).
export const linesFromBill = (bill) => [...(bill.lines ?? [])].reverse().map((l) => ({
  productId: l.productId, name: l.name, localName: l.localName ?? null, unit: l.unit, mrp: Number(l.mrp), price: Number(l.price), quantity: Number(l.quantity),
}));

// GAP01b (Mahesh, 15 Dec 2026): a /quote answer is a priced bill with lines and a total in numbers.
export const isQuote = (data) => !!data && Array.isArray(data.lines) && typeof data.total === 'number' && Number.isFinite(data.total);

// GAP01b: today's rate and MRP from a /quote answer onto the cart lines, matched by product. changed tells the counter to
// say so. Lines the quote does not have stay as they are.
export function pricesFromQuote(lines, quote) {
  const byProduct = new Map((quote?.lines ?? []).map((l) => [l.productId, l]));
  let changed = false;
  const next = lines.map((line) => {
    const fresh = byProduct.get(line.productId);
    if (!fresh) return line;
    const price = Number(fresh.price);
    const mrp = Number(fresh.mrp);
    if (!Number.isFinite(price) || !Number.isFinite(mrp) || (price === line.price && mrp === line.mrp)) return line;
    changed = true;
    return { ...line, price, mrp };
  });
  return { lines: next, changed };
}
