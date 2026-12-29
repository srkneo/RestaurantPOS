// Bills and payments on the phone, with the rules, numbers and messages of Modules/Billing/BillService.cs. The money itself is in money.js.
import { bad, conflict, missing, text } from './refuse.js';
import { change, insert, next, one } from './store.js';
import { divide, paise, rupees, taxSummary, workOutBill } from './money.js';
import { billing, businessDate, counterSettings, isDate, isGstin, owner, store } from './shop.js';
import { linesOf, orderOf, setStatus } from './orders.js';

const CHANGED = 'This bill was changed on another screen.';
const LARGE = "Bills of Rs 50,000 or more need the customer's name and address (GST rule). Add them under Customer GST details.";
const TITLES = { Regular: 'Tax Invoice', Composition: 'Bill of Supply', None: 'Bill' };
const NOTES = { Composition: 'Composition taxable person, not eligible to collect tax on supplies' };
const OUTSIDE = 'Items outside GST (alcohol): no GST charged; state VAT rules apply.';
const MIXED = 'Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes. Bill them on their own bill.';

const paymentsOf = (db, id) => db.all('SELECT * FROM payment WHERE bill_id = ? ORDER BY id', [id]);
const paid = (list) => list.reduce((sum, p) => sum + p.amount, 0);
const openOf = (bill, list) => (bill.status === 'Void' ? 0 : Math.max(bill.total - paid(list), 0));
export const dueOf = (db, bill) => openOf(bill, paymentsOf(db, bill.id));
const needsBuyer = (b) => b.tax_mode !== 'None' && b.status === 'Unpaid' && b.taxable >= 5000000 && !(text(b.customer_name) && text(b.buyer_address));
const fixed = (p) => rupees(p).toFixed(2);
export const billOf = (db, id) => one(db, 'SELECT * FROM bill WHERE id = ?', [id]) ?? missing();

export function billDto(db, b) {
  const lines = db.all('SELECT * FROM bill_line WHERE bill_id = ? ORDER BY id', [b.id]);
  const payments = paymentsOf(db, b.id);
  const shop = JSON.parse(b.shop);
  const later = one(db, 'SELECT customer_id, at FROM due WHERE bill_id = ?', [b.id]);
  const tax = (r) => ({ taxableValue: rupees(r.taxable), cgst: rupees(r.cgst), sgst: rupees(r.sgst) });
  return {
    id: b.id, orderId: b.order_id, invoiceNumber: b.number, title: TITLES[b.tax_mode],
    taxNote: NOTES[b.tax_mode] ?? (b.outside_gst ? OUTSIDE : null), issuedAt: b.issued_at, businessDate: b.date,
    taxMode: b.tax_mode, pricesIncludeTax: Boolean(b.included), status: b.status, orderLabel: b.label, tokenNumber: b.token, customerName: b.customer_name,
    customerPhone: b.customer_phone, itemsTotal: rupees(b.items_total), discount: rupees(b.discount), ...tax(b), roundOff: rupees(b.round_off),
    total: rupees(b.total), voidReason: b.void_reason, voidedAt: b.voided_at, printCount: b.prints, version: b.version,
    store: { restaurantName: shop.restaurantName, outletName: shop.outletName, address: shop.address, phone: shop.phone, gstin: b.outside_gst ? null : shop.gstin, fssai: shop.fssai, footer: shop.receiptFooter, header: shop.receiptHeader },
    lines: lines.map((l) => ({ itemName: l.name, quantity: l.quantity, unitPrice: rupees(l.price), taxRate: l.rate / 100, amount: rupees(l.amount), discount: rupees(l.discount), ...tax(l), options: null, chargeKind: l.kind, complimentary: false, offerDiscount: 0 })),
    taxSummary: b.tax_mode === 'Regular' ? taxSummary(lines).map((r) => ({ taxRate: r.rate / 100, ...tax(r) })) : [],
    amountPaid: rupees(paid(payments)), amountDue: rupees(openOf(b, payments)), paidAt: b.paid_at,
    payments: payments.map((p) => ({ id: p.id, method: p.method, amount: rupees(p.amount), tendered: p.tendered === null ? null : rupees(p.tendered), change: p.change === null ? null : rupees(p.change), reference: p.reference, receivedAt: p.at })),
    creditedAt: null, voidApprovedBy: null, shareToken: null, buyerGstin: b.buyer_gstin, buyerAddress: b.buyer_address, sac: b.buyer_gstin ? '996331' : null,
    needsBuyerDetails: needsBuyer(b), cashierName: b.cashier, waiterName: null, pointsEarned: null, pointsBalance: null, deliveryAddress: null,
    packingCharge: rupees(b.packing), deliveryCharge: rupees(b.delivery), complimentaryValue: 0, complimentaryReason: null, buyOneGetOneValue: 0,
    discountCategoryName: null, discountCategoryPercent: null, discountReason: null, couponCode: null, customerGroupName: null, customerGroupPercent: null,
    dueCustomerId: later?.customer_id ?? null, dueAt: later?.at ?? null, guests: null,
  };
}

// INV/26-27/000001: at most 16 characters (GST rule), a new series each April. After a restore the series gets a letter (backup.js).
export const yearOf = (date) => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) >= 4 ? 0 : 1);
export function billNumber(prefix, year, seq) {
  const years = [year % 100, (year + 1) % 100].map((y) => String(y).padStart(2, '0')).join('-');
  return `${prefix}/${years}/${String(seq).padStart(Math.max(16 - prefix.length - years.length - 2, 1), '0')}`;
}

function discountOf(body, itemsTotal) {
  if (body.discountPercent != null && body.discountAmount != null) bad('Give a discount in percent or in rupees, not both.');
  if (body.discountPercent != null) {
    if (!(body.discountPercent >= 0 && body.discountPercent <= 100)) bad('The discount percent must be between 0 and 100.');
    return divide(BigInt(itemsTotal) * BigInt(Math.round(body.discountPercent * 10000)), 1000000);
  }
  if (body.discountAmount == null) return 0;
  const amount = paise(body.discountAmount);
  if (!(amount >= 0 && amount <= itemsTotal)) bad('The discount must be between 0 and the items total.');
  return amount;
}

function packingOf(db, body) {
  if (body.deliveryCharge > 0) bad('A delivery charge is only for delivery orders.');
  const amount = paise(body.packingCharge ?? counterSettings(db).packingCharge);
  if (!(amount >= 0 && amount <= 50000)) bad('The packing charge must be from 0 to 500.');
  return amount;
}

export function createBill(db, orderId, body, now) {
  const order = orderOf(db, orderId);
  if (order.status === 'Cancelled') bad('A cancelled order cannot be billed.');
  const already = one(db, "SELECT id FROM bill WHERE order_id = ? AND status <> 'Void'", [orderId]);
  if (already) conflict('This order already has a bill.', { code: 'already-billed', billId: already.id });
  const settings = billing(db);
  const shop = store(db);
  if (settings.taxMode !== 'None' && !shop.gstin) bad('Add your GSTIN in Store first, or set the tax mode to No GST.');
  const ordered = linesOf(db, orderId);
  const outside = settings.taxMode !== 'None' && ordered.some((l) => l.outside_gst);
  if (outside && !ordered.every((l) => l.outside_gst)) bad(MIXED);
  const taxMode = outside ? 'None' : settings.taxMode;
  const lines = ordered.map((l) => ({ item_id: l.item_id, name: l.name, quantity: l.quantity, price: l.price, rate: taxMode === 'Regular' ? l.rate : 0 }));
  const discount = discountOf(body, lines.reduce((sum, l) => sum + l.quantity * l.price, 0));
  const packing = packingOf(db, body);
  const money = workOutBill({ lines, taxMode, included: settings.pricesIncludeTax, discount, charges: [{ kind: 'Packing', name: 'Packing charge', amount: packing }] });
  const date = businessDate(db, now);
  const year = yearOf(date);
  const seq = next(db, `bill-${year}-${settings.series ?? ''}`);
  const id = insert(db, 'bill', {
    order_id: orderId, number: billNumber(settings.billPrefix + (settings.series ?? ''), year, seq), seq, date, issued_at: now.toISOString(), status: 'Unpaid', version: 1,
    tax_mode: taxMode, included: settings.pricesIncludeTax ? 1 : 0, outside_gst: outside ? 1 : 0, items_total: money.itemsTotal, discount, taxable: money.taxable,
    cgst: money.cgst, sgst: money.sgst, round_off: money.roundOff, total: money.total, packing, delivery: 0, label: 'Takeaway', token: order.token,
    customer_name: order.customer_name, customer_phone: order.customer_phone, cashier: owner(db).name, shop: JSON.stringify(shop),
  });
  money.lines.forEach((l) => insert(db, 'bill_line', { bill_id: id, ...l }));
  money.charges.forEach((l) => insert(db, 'bill_line', { bill_id: id, ...l }));
  return billDto(db, billOf(db, id));
}

export const billOfOrder = (db, orderId) => {
  const bill = one(db, "SELECT * FROM bill WHERE order_id = ? AND status <> 'Void'", [orderId]) ?? missing();
  return billDto(db, bill);
};

export function billsOf(db, date, now) {
  if (date && !isDate(date)) bad('Use the date format yyyy-MM-dd.');
  return db.all('SELECT * FROM bill WHERE date = ? ORDER BY id DESC', [date || businessDate(db, now)]).map((b) => ({
    id: b.id, orderId: b.order_id, invoiceNumber: b.number, issuedAt: b.issued_at, orderLabel: b.label, tokenNumber: b.token, total: rupees(b.total), status: b.status, version: b.version,
  }));
}

function forChange(db, id, version) {
  const bill = billOf(db, id);
  if (bill.version !== version) conflict(CHANGED);
  return bill;
}

export function pay(db, id, body, now) {
  const bill = forChange(db, id, body.version);
  if (bill.status === 'Void') bad('This bill is void.');
  if (bill.status === 'Paid') bad('This bill is already paid.');
  if (needsBuyer(bill)) bad(LARGE);
  const method = ['Cash', 'Upi', 'Waived'].find((m) => m.toLowerCase() === String(body.method ?? '').toLowerCase());
  if (!method) bad('Choose Cash or UPI.');
  const before = paymentsOf(db, id);
  const due = openOf(bill, before);
  const amount = paise(body.amount);
  if (!(amount > 0)) bad('Enter an amount above 0.');
  if (amount > due) bad(`Only ${fixed(due)} is due on this bill.`);
  if (method === 'Waived') {
    const most = billing(db).smallChangeLimit;
    if (!(most > 0)) bad('Waiving small change is turned off for this outlet.');
    if (!before.some((p) => p.method !== 'Waived')) bad('Take the payment first, then waive the small change that is left.');
    if (amount !== due) bad('Waive exactly the amount still due.');
    if (amount > paise(most)) bad(`Only up to ${most} rupees of small change can be waived.`);
  }
  const reference = text(body.reference);
  if (reference?.length > 40) bad('The reference can be at most 40 characters.');
  const tendered = method === 'Cash' && body.tendered != null ? paise(body.tendered) : null;
  if (tendered !== null && !(tendered >= amount)) bad('The cash received is less than the amount.');
  insert(db, 'payment', { bill_id: id, method, amount, tendered, change: tendered === null ? null : tendered - amount, reference, at: now.toISOString() });
  const full = amount === due;
  change(db, 'bill', id, { version: bill.version + 1, ...(full && { status: 'Paid', paid_at: now.toISOString() }) });
  const order = orderOf(db, bill.order_id);
  if (full && !['Completed', 'Cancelled'].includes(order.status)) setStatus(db, order.id, 'Completed');
  return billDto(db, billOf(db, id));
}

export function voidBill(db, id, body, now) {
  const bill = forChange(db, id, body.version);
  if (bill.status === 'Void') bad('This bill is already void.');
  const reason = text(body.reason);
  if (!reason) bad('Give a reason for voiding the bill.');
  if (reason.length > 200) bad('The reason can be at most 200 characters.');
  change(db, 'bill', id, { status: 'Void', void_reason: reason, voided_at: now.toISOString(), version: bill.version + 1 });
  return billDto(db, billOf(db, id));
}

export function setPhone(db, id, body) {
  billOf(db, id);
  const phone = String(body.phone ?? '').trim().replace(/[\s-]+/g, '').replace(/^(\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  if (!/^[6-9]\d{9}$/.test(phone)) bad('Enter a 10-digit mobile number.');
  change(db, 'bill', id, { customer_phone: phone });
  return billDto(db, billOf(db, id));
}

export function setBuyer(db, id, body) {
  const bill = forChange(db, id, body.version);
  if (bill.status === 'Void') bad('This bill is void.');
  if (bill.status === 'Paid') bad('A paid bill cannot be changed. Void it and make a new one.');
  const gstin = text(body.gstin)?.toUpperCase() ?? null;
  const [name, address] = [text(body.name), text(body.address)];
  if (name?.length > 100) bad('The name can be at most 100 characters.');
  if (address?.length > 300) bad('The address can be at most 300 characters.');
  if (gstin) {
    if (!isGstin(gstin)) bad('Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.');
    if (!name || !address) bad("A bill with the customer's GSTIN needs their name and address.");
    if (gstin === JSON.parse(bill.shop).gstin) bad("This is your own GSTIN. Enter the customer's GSTIN.");
    if (bill.tax_mode === 'None') bad('This bill has no GST, so a customer GSTIN cannot be added.');
  }
  change(db, 'bill', id, { buyer_gstin: gstin, customer_name: name, buyer_address: address, version: bill.version + 1 });
  return billDto(db, billOf(db, id));
}

export function printed(db, id) {
  const prints = billOf(db, id).prints + 1;
  change(db, 'bill', id, { prints });
  return { printCount: prints };
}

// The picture for the customer's phone, on the screen and on paper. draw comes from qr.js.
export function upiQr(db, id, draw) {
  return { svg: draw(upiLink(db, id).link) };
}

// For a printer that draws the QR code itself.
export function qrTexts(db, id) {
  const bill = billOf(db, id);
  const open = bill.status === 'Unpaid' && billing(db).upiId && dueOf(db, bill) > 0;
  return { upi: open ? upiLink(db, id).link : null, feedback: null, review: null, billLink: null };
}

export function upiLink(db, id) {
  const bill = billOf(db, id);
  const settings = billing(db);
  if (!settings.upiId) bad('Add your UPI ID in billing settings first.');
  const due = dueOf(db, bill);
  if (due <= 0) bad('Nothing is due on this bill.');
  const name = encodeURIComponent(settings.upiName || JSON.parse(bill.shop).restaurantName);
  return { link: `upi://pay?pa=${settings.upiId}&pn=${name}&am=${fixed(due)}&cu=INR&tn=${encodeURIComponent(bill.number)}`, amount: rupees(due), upiId: settings.upiId };
}
