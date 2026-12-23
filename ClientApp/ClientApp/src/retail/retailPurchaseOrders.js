import { quantityOf } from './RetailStockPage';
import { priceOf, today } from './RetailPurchasesPage';

// P7-01b (Mahesh, 15 Dec 2026): helpers for grocery purchase orders. They repeat the server's checks so the owner sees a
// problem before saving; the server checks again.
const MAX_LINES = 200;

export const ORDER_STATUSES = ['draft', 'sent', 'part', 'received', 'closed', 'cancelled'];
export const OPEN_STATUSES = ['draft', 'sent', 'part'];

export const isOpen = (status) => OPEN_STATUSES.includes(status);

// A 10-digit Indian mobile number from what was typed (+91, 0, spaces and dashes allowed), or null.
export function mobileOf(text) {
  let digits = String(text ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

// A new order line for a product found by scan, search or the low-stock list.
export function orderLineFor(product, quantity = '1') {
  return {
    productId: product.id ?? product.productId,
    name: product.name,
    unit: product.unit,
    quantity: String(quantity),
    costPrice: product.costPrice == null ? '' : String(product.costPrice),
  };
}

// Low-stock suggestions added to the lines already there; a product already on the order is left as it is.
export function withSuggestions(lines, suggestions) {
  const have = new Set(lines.map((l) => l.productId));
  const added = suggestions.filter((s) => !have.has(s.productId)).map((s) => orderLineFor(s, s.quantity));
  return { lines: [...lines, ...added], added: added.length };
}

// The body for POST or PUT /api/retail/purchase-orders, or { error, vars } with the key of the first problem.
export function orderBody(form, lines, now = new Date()) {
  const supplier = String(form.supplier ?? '').trim();
  const phoneText = String(form.supplierPhone ?? '').trim();
  const note = String(form.note ?? '').trim();
  if (!supplier) return { error: 'retail.purchases.supplierNeeded' };
  if (supplier.length > 100) return { error: 'retail.purchases.supplierLong' };
  const phone = phoneText ? mobileOf(phoneText) : null;
  if (phoneText && !phone) return { error: 'retail.orders.phoneBad' };
  if (form.expectedOn && form.expectedOn < today(now)) return { error: 'retail.orders.pastDate' };
  if (note.length > 200) return { error: 'retail.purchases.noteLong' };
  if (lines.length === 0) return { error: 'retail.purchases.noLines' };
  if (lines.length > MAX_LINES) return { error: 'retail.orders.tooMany' };
  const body = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const vars = { line: i + 1 };
    const qty = quantityOf(l.quantity, l.unit);
    if (qty.error) return { error: qty.error, vars };
    const cost = priceOf(l.costPrice, false);
    if (cost.error) return { error: cost.error, vars };
    body.push({ productId: l.productId, quantity: qty.value, costPrice: cost.value });
  }
  return { body: { supplier, supplierPhone: phone, expectedOn: form.expectedOn || null, note: note || null, lines: body } };
}

// Receive lines from an order: what is left to come, the order's cost (or nothing) and the product's MRP.
export function receiveLinesFor(order) {
  return order.lines.filter((l) => Number(l.left) > 0).map((l) => ({
    productId: l.productId,
    name: l.name,
    unit: l.unit,
    left: l.left,
    quantity: String(l.left),
    costPrice: l.costPrice == null ? '' : String(l.costPrice),
    mrp: l.mrp ? String(l.mrp) : '',
  }));
}

// The body for POST /api/retail/purchase-orders/{id}/receive; lines with an empty or 0 quantity did not come.
export function receiveBody(form, lines, now = new Date()) {
  const billNo = String(form.billNo ?? '').trim();
  const note = String(form.note ?? '').trim();
  if (!billNo) return { error: 'retail.purchases.billNoNeeded' };
  if (billNo.length > 40) return { error: 'retail.purchases.billNoLong' };
  if (form.billDate && form.billDate > today(now)) return { error: 'retail.purchases.future' };
  if (note.length > 200) return { error: 'retail.purchases.noteLong' };
  const body = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (String(l.quantity ?? '').trim() === '' || Number(l.quantity) === 0) continue;
    const vars = { line: i + 1 };
    const qty = quantityOf(l.quantity, l.unit);
    if (qty.error) return { error: qty.error, vars };
    const cost = priceOf(l.costPrice, true);
    if (cost.error) return { error: cost.error, vars };
    const mrp = priceOf(l.mrp, false);
    if (mrp.error) return { error: mrp.error, vars };
    if (mrp.value != null && cost.value > mrp.value) return { error: 'retail.purchases.costAboveMrp', vars };
    body.push({ productId: l.productId, quantity: qty.value, costPrice: cost.value, mrp: mrp.value });
  }
  if (body.length === 0) return { error: 'retail.orders.nothingCame' };
  return { body: { billNo, billDate: form.billDate || today(now), note: note || null, lines: body } };
}

// Links that open WhatsApp or the SMS app with the order text; the owner presses Send there.
export function whatsappLink(phone, text) {
  const to = phone ? `91${phone}` : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export function smsLink(phone, text) {
  return `sms:${phone ? `+91${phone}` : ''}?body=${encodeURIComponent(text)}`;
}
