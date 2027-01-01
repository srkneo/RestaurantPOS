// Bills and payments on the phone, with the rules, numbers and messages of Modules/Billing/BillService.cs. The money itself is in money.js.
import { bad, conflict, missing, Refusal, text } from './refuse.js';
import { change, insert, next, note, one } from './store.js';
import { divide, paise, rupees, taxSummary, workOutBill } from './money.js';
import { billing, businessDate, counterSettings, isDate, isGstin, reviewLink, store } from './shop.js';
import { approver, checkDiscount, user } from './staff.js';
import { addItems, linesOf, orderDto, orderOf } from './orders.js';
import { finishPaid } from './kitchen.js';
import { billName } from './options.js';
import { creditedAt, notCredited } from './credit.js';
import { earn, redeem, takeBack } from './guests.js';
import { advanceFor } from './advance.js';
import { linkOf, shareToken } from './billLinks.js';
import { bogoOffers, categoryChoice, giveBackUse, inCategory, ownerDiscount, takeUse } from './offers.js';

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
    lines: lines.map((l) => ({ itemName: l.name, quantity: l.quantity, unitPrice: rupees(l.price), taxRate: l.rate / 100, amount: rupees(l.amount), discount: rupees(l.discount), ...tax(l), options: l.options, chargeKind: l.kind, complimentary: Boolean(l.free), offerDiscount: rupees(l.offer) })),
    taxSummary: b.tax_mode === 'Regular' ? taxSummary(lines).map((r) => ({ taxRate: r.rate / 100, ...tax(r) })) : [],
    amountPaid: rupees(paid(payments)), amountDue: rupees(openOf(b, payments)), paidAt: b.paid_at,
    payments: payments.map((p) => ({ id: p.id, method: p.method, amount: rupees(p.amount), tendered: p.tendered === null ? null : rupees(p.tendered), change: p.change === null ? null : rupees(p.change), reference: p.reference, receivedAt: p.at })),
    creditedAt: creditedAt(db, b.id), voidApprovedBy: b.void_by, shareToken: shareToken(db, b.id), buyerGstin: b.buyer_gstin, buyerAddress: b.buyer_address, sac: b.buyer_gstin ? '996331' : null,
    needsBuyerDetails: needsBuyer(b), cashierName: b.cashier, waiterName: b.waiter, pointsEarned: b.points_earned, pointsBalance: b.points_balance, deliveryAddress: b.address,
    packingCharge: rupees(b.packing), deliveryCharge: rupees(b.delivery), complimentaryValue: rupees(b.free_value), complimentaryReason: b.free_reason, buyOneGetOneValue: rupees(b.bogo_value),
    discountCategoryName: b.off_category_name, discountCategoryPercent: b.off_category_percent, discountReason: b.off_reason, couponCode: b.coupon_code,
    customerGroupName: b.group_name, customerGroupPercent: b.group_percent,
    dueCustomerId: later?.customer_id ?? null, dueAt: later?.at ?? null, guests: b.guests,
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

// The charges for a new bill: those of the settings, or typed for this bill (0 takes one off). Never on a table.
function chargesOf(db, type, body) {
  const usual = counterSettings(db);
  const within = (value, most, name) => { const p = paise(value); if (!(p >= 0 && p <= most * 100)) bad(`The ${name} charge must be from 0 to ${most}.`); return p; };
  const typed = { packing: body.packingCharge == null ? null : within(body.packingCharge, 500, 'packing'), delivery: body.deliveryCharge == null ? null : within(body.deliveryCharge, 1000, 'delivery') };
  if (type === 'DineIn') return typed.packing > 0 || typed.delivery > 0 ? bad('Packing and delivery charges are only for takeaway and delivery orders.') : { packing: 0, delivery: 0 };
  if (type === 'Takeaway' && typed.delivery > 0) bad('A delivery charge is only for delivery orders.');
  return { packing: typed.packing ?? paise(usual.packingCharge), delivery: type === 'Delivery' ? typed.delivery ?? paise(usual.deliveryCharge) : 0 };
}
const NO_CHARGES = { packing: 0, delivery: 0 };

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
  const lines = billLines(ordered, taxMode);
  const bogo = body.applyBuyOneGetOne !== false;
  const offers = bogo ? bogoOffers(db, ordered) : lines.map(() => 0);
  const category = categoryChoice(db, body, ordered);
  const base = leftOf(lines, offers, category?.lines);
  if (category && paise(body.discountAmount ?? 0) > base) bad(`The discount is more than the ${category.name} dishes on this bill (${fixed(base)}).`);
  const given = ownerDiscount(db, body, order, base, now);
  const discount = given ? given.amount : discountOf(body, base);
  if (!given && discount > 0 && base > 0) checkDiscount(db, orderId, body, discount, base, now);
  if (category && discount <= 0) bad('Give the category discount in percent or rupees.');
  const charges = chargesOf(db, order.type, body);
  const { packing, delivery } = ordered.every((l) => l.free) ? NO_CHARGES : charges;
  const money = workOutBill({ lines, taxMode, included: settings.pricesIncludeTax, discount, charges: chargeLines(packing, delivery), offers, discountOn: category?.lines });
  const date = businessDate(db, now);
  const year = yearOf(date);
  const seq = next(db, `bill-${year}-${settings.series ?? ''}`);
  const id = insert(db, 'bill', {
    order_id: orderId, number: billNumber(settings.billPrefix + (settings.series ?? ''), year, seq), seq, date, issued_at: now.toISOString(), status: 'Unpaid', version: 1,
    tax_mode: taxMode, included: settings.pricesIncludeTax ? 1 : 0, outside_gst: outside ? 1 : 0, items_total: money.itemsTotal, discount, taxable: money.taxable,
    cgst: money.cgst, sgst: money.sgst, round_off: money.roundOff, total: money.total, packing, delivery, label: labelOf(db, order), token: order.token,
    address: order.address, guests: order.type === 'DineIn' ? order.guests : null, waiter: order.type === 'DineIn' ? order.taken_by : null,
    customer_name: order.customer_name, customer_phone: order.customer_phone, cashier: user(db).name, shop: JSON.stringify(shop),
    bogo: bogo ? 1 : 0, bogo_value: offers.reduce((sum, o) => sum + o, 0), coupon_id: given?.coupon_id ?? null, coupon_code: given?.coupon_code ?? null,
    group_name: given?.group_name ?? null, group_percent: given?.group_percent ?? null, off_category: category?.id ?? null, off_category_name: category?.name ?? null,
    off_category_percent: category ? body.discountPercent ?? null : null, off_reason: category?.reason ?? null,
  });
  keepLines(db, id, money);
  linkOf(db, { id });
  onTheHouse(db, id, order, ordered, now);
  // Money taken with an advance order pays this bill first.
  for (const p of advanceFor(db, orderId)) {
    const due = dueOf(db, billOf(db, id));
    if (due <= 0) break;
    const used = Math.min(p.amount, due);
    take(db, billOf(db, id), { method: 'Advance', amount: used, reference: `Advance order ${p.advance}` }, now);
    change(db, 'advance_payment', p.id, { bill_id: id, used });
  }
  return billDto(db, billOf(db, id));
}

// What is left to give a discount on: after buy one get one, of these lines only.
const leftOf = (lines, offers, only) => lines.reduce((sum, l, i) => sum + (only && !only[i] ? 0 : l.quantity * l.price - offers[i]), 0);
const chargeLines = (packing, delivery) => [{ kind: 'Packing', name: 'Packing charge', amount: packing }, { kind: 'Delivery', name: 'Delivery charge', amount: delivery }];
function labelOf(db, order) {
  if (order.type !== 'DineIn') return order.type;
  const table = order.table_id === null ? null : one(db, 'SELECT number FROM dining_table WHERE id = ?', [order.table_id]);
  return table ? `Table ${table.number}` : 'Dine-in';
}
// A dish on the house stays on the bill with 0 and no tax.
const billLines = (ordered, taxMode) => ordered.map((l) => ({ item_id: l.item_id, name: billName(l), options: l.options, quantity: l.quantity, price: l.free ? 0 : l.price, rate: taxMode === 'Regular' ? l.rate : 0, free: l.free }));
const keepLines = (db, id, money) => [...money.lines, ...money.charges].forEach((l) => insert(db, 'bill_line', { bill_id: id, ...l }));

// What the free dishes are worth. Everything free and nothing to pay: the bill is Paid at once, without a payment.
function onTheHouse(db, id, order, ordered, now) {
  const bill = billOf(db, id);
  const value = ordered.filter((l) => l.free).reduce((sum, l) => sum + l.quantity * l.price, 0);
  const paidNow = bill.status === 'Unpaid' && bill.total === 0 && ordered.every((l) => l.free);
  change(db, 'bill', id, { free_value: value, free_reason: value > 0 ? order.free_reason : null, ...(paidNow && { status: 'Paid', paid_at: now.toISOString() }) });
}

// More dishes, or a dish on the house, on a bill that is made but not paid: the same bill number, worked out again.
function workOutAgain(db, bill, now) {
  const ordered = linesOf(db, bill.order_id);
  if (bill.outside_gst ? ordered.some((l) => !l.outside_gst) : bill.tax_mode !== 'None' && ordered.some((l) => l.outside_gst)) bad(MIXED);
  const lines = billLines(ordered, bill.tax_mode);
  const offers = bill.bogo ? bogoOffers(db, ordered) : lines.map(() => 0);
  const discountOn = bill.off_category ? inCategory(db, ordered, bill.off_category) : null;
  const discount = Math.min(bill.discount, leftOf(lines, offers, discountOn));
  const { packing, delivery } = ordered.every((l) => l.free) ? NO_CHARGES : bill;
  const money = workOutBill({ lines, taxMode: bill.tax_mode, included: Boolean(bill.included), discount, charges: chargeLines(packing, delivery), offers, discountOn });
  db.run('DELETE FROM bill_line WHERE bill_id = ?', [bill.id]);
  keepLines(db, bill.id, money);
  change(db, 'bill', bill.id, {
    items_total: money.itemsTotal, discount, taxable: money.taxable, cgst: money.cgst, sgst: money.sgst, round_off: money.roundOff, total: money.total, packing, delivery, version: bill.version + 1, bogo_value: offers.reduce((sum, o) => sum + o, 0),
  });
  onTheHouse(db, bill.id, orderOf(db, bill.order_id), ordered, now);
}

export function addToOrder(db, orderId, body, now) {
  const bill = addItems(db, orderId, body, now);
  if (bill) workOutAgain(db, bill, now);
  return orderDto(db, orderOf(db, orderId));
}

export function complimentary(db, orderId, body, now) {
  const free = body.free !== false;
  const reason = text(body.reason);
  if (free && !(reason?.length >= 3 && reason.length <= 100)) bad('Give a reason of 3 to 100 characters.');
  const order = orderOf(db, orderId);
  if (order.status === 'Cancelled') bad('A cancelled order cannot be changed.');
  const all = linesOf(db, orderId);
  const wanted = [...new Set(Array.isArray(body.itemIds) ? body.itemIds : [])];
  const chosen = body.wholeOrder ? all : all.filter((l) => wanted.includes(l.id));
  if (!chosen.length || (!body.wholeOrder && chosen.length !== wanted.length)) bad('Choose the items of this order to make complimentary.');
  const bill = one(db, "SELECT * FROM bill WHERE order_id = ? AND status <> 'Void'", [orderId]);
  if (bill && (bill.status !== 'Unpaid' || paymentsOf(db, bill.id).length)) conflict('This bill is already paid. Void it first if it must change.', { code: 'paid' });
  const by = approver(db, body, now);
  const names = chosen.map((l) => l.name).join(', ');
  note(db, 'Approve', 'KitchenOrder', orderId, { approval: free ? `Complimentary (${reason}): ${names}. Allowed by ${by}` : `Complimentary taken off: ${names}. By ${by}` });
  chosen.forEach((l) => change(db, 'order_item', l.id, { free: free ? 1 : 0 }));
  const after = linesOf(db, orderId);
  const keeps = after.some((l) => l.free) ? order.free_reason : null;
  change(db, 'orders', orderId, { free_reason: free ? reason : keeps, version: order.version + 1 });
  if (bill) workOutAgain(db, bill, now);
  return {
    order: orderDto(db, orderOf(db, orderId)), complimentaryValue: rupees(after.filter((l) => l.free).reduce((sum, l) => sum + l.quantity * l.price, 0)),
    billId: bill?.id ?? null, billStatus: bill ? billOf(db, bill.id).status : null,
  };
}

// What is still due, shared by 2 to 20 people or by percent, in whole rupees that add up exactly. Paise left over go on share 1.
export function shares(db, id, query) {
  const bill = billOf(db, id);
  if (bill.status === 'Paid') conflict('This bill is already paid.', { code: 'paid' });
  if (bill.status === 'Void') bad('This bill is void.');
  notCredited(db, id);
  const percents = text(query.percents);
  if ((query.parts !== undefined) === Boolean(percents)) bad('Choose either a number of people or percents.');
  let weights;
  if (percents) {
    weights = percents.split(',').map((p) => (/^\d{1,9}$/.test(p.trim()) ? Number(p) : NaN));
    if (weights.some(Number.isNaN)) bad('Percents must be whole numbers, like 60,40.');
    if (weights.length < 2 || weights.length > 10) bad('Use between 2 and 10 percents.');
    if (weights.some((w) => w <= 0)) bad('Every percent must be above 0.');
    if (weights.reduce((a, b) => a + b, 0) !== 100) bad('The percents must add up to 100.');
  } else {
    const parts = Number(query.parts);
    if (!(Number.isInteger(parts) && parts >= 2 && parts <= 20)) bad('Split between 2 and 20 people.');
    weights = Array(parts).fill(1);
  }
  const due = dueOf(db, bill);
  const whole = Math.floor(due / 100);
  const all = weights.reduce((a, b) => a + b, 0);
  const amounts = weights.map((w) => Math.floor((whole * w) / all));
  const spare = whole - amounts.reduce((a, b) => a + b, 0);
  for (let i = 0; i < spare; i += 1) amounts[i] += 1;
  if (amounts.some((a) => a < 1)) bad('Each share must be at least 1 rupee. Use fewer shares.');
  return {
    billId: id, invoiceNumber: bill.number, total: rupees(bill.total), amountPaid: rupees(paid(paymentsOf(db, id))), amountDue: rupees(due), mode: percents ? 'percent' : 'equal', version: bill.version,
    shares: amounts.map((a, i) => ({ number: i + 1, of: amounts.length, percent: percents ? weights[i] : null, amount: rupees(a * 100 + (i === 0 ? due % 100 : 0)) })),
  };
}

const METHOD = { Cash: 'Cash', Upi: 'UPI' };
// Money taken as cash was UPI, or the other way round. Only today; the amount never changes.
export function changeMethod(db, id, paymentId, body, now) {
  const bill = one(db, 'SELECT * FROM bill WHERE id = ?', [id]);
  const payment = bill && one(db, 'SELECT * FROM payment WHERE id = ? AND bill_id = ?', [paymentId, id]);
  if (!payment) throw new Refusal(404, { message: 'This payment was not found.' });
  if (bill.version !== body.version) conflict(CHANGED);
  if (bill.status === 'Void') bad('This bill is void.');
  notCredited(db, id);
  const method = Object.keys(METHOD).find((m) => m.toLowerCase() === String(body.method ?? '').trim().toLowerCase());
  if (!method) bad('Choose Cash or UPI.');
  if (!METHOD[payment.method]) bad('Only a Cash or UPI payment can be changed.');
  if (payment.method === method) bad(`This payment is ${METHOD[method]} already.`);
  if (businessDate(db, new Date(payment.at)) !== businessDate(db, now)) bad('Only a payment of today can be changed. The day of this payment is closed.');
  const by = approver(db, body, now);
  note(db, 'Approve', 'Bill', bill.number, { approval: `Payment of ${fixed(payment.amount)} changed from ${METHOD[payment.method]} to ${METHOD[method]}, allowed by ${by}` });
  change(db, 'payment', paymentId, { method, tendered: null, change: null, reference: null });
  change(db, 'bill', id, { version: bill.version + 1 });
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

// Writes one payment down. true: the bill is paid with it.
function take(db, bill, payment, now) {
  const full = payment.amount === dueOf(db, bill);
  insert(db, 'payment', { bill_id: bill.id, tendered: null, change: null, ...payment, at: now.toISOString() });
  change(db, 'bill', bill.id, { version: bill.version + 1, ...(full && { status: 'Paid', paid_at: now.toISOString() }) });
  if (full) {
    takeUse(db, bill);
    earn(db, bill, paymentsOf(db, bill.id), now);
  }
  return full;
}

export function pay(db, id, body, now) {
  const bill = forChange(db, id, body.version);
  if (bill.status === 'Void') bad('This bill is void.');
  notCredited(db, id);
  if (bill.status === 'Paid') bad('This bill is already paid.');
  if (needsBuyer(bill)) bad(LARGE);
  const method = ['Cash', 'Upi', 'Waived', 'Points'].find((m) => m.toLowerCase() === String(body.method ?? '').toLowerCase());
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
  const points = method === 'Points' ? redeem(db, bill, amount, now) : 0;
  const tendered = method === 'Cash' && body.tendered != null ? paise(body.tendered) : null;
  if (tendered !== null && !(tendered >= amount)) bad('The cash received is less than the amount.');
  const full = take(db, bill, { method, amount, tendered, change: tendered === null ? null : tendered - amount, reference: points ? `${points} points` : reference }, now);
  if (full) finishPaid(db, orderOf(db, bill.order_id), now);
  return billDto(db, billOf(db, id));
}

export function voidBill(db, id, body, now) {
  const approvedBy = approver(db, body, now);
  const bill = forChange(db, id, body.version);
  if (bill.status === 'Void') bad('This bill is already void.');
  notCredited(db, id, bad, 'This bill has a credit note and cannot be voided.');
  const reason = text(body.reason);
  if (!reason) bad('Give a reason for voiding the bill.');
  if (reason.length > 200) bad('The reason can be at most 200 characters.');
  change(db, 'bill', id, { status: 'Void', void_reason: reason, voided_at: now.toISOString(), void_by: approvedBy, version: bill.version + 1 });
  takeBack(db, bill, now);
  giveBackUse(db, bill);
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
  notCredited(db, id);
  if (bill.status === 'Paid') bad('A paid bill cannot be changed. Make a credit note instead.');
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

// Same rules as BillFinder.cs: a bill of any day by its count (5), its number (INV/26-27/0005) or the end of a mobile number.
export function findBills(db, q) {
  const words = String(q ?? '').trim();
  if (words.length === 0 || words.length > 24) bad('Type a bill number or a mobile number.');
  const digits = words.replace(/\D/g, '');
  const numeric = digits !== '' && /^[\d +-]*$/.test(words);
  const count = numeric && digits.length <= 7 && digits === words ? Number(digits) : null;
  const phone = numeric && digits.length >= 4 ? digits.slice(-10) : null;
  const [where, values] = count === null && phone === null
    ? ['instr(upper(number), ?) > 0', [words.toUpperCase()]]
    : ['seq = ? OR substr(customer_phone, -length(?)) = ?', [count, phone, phone]];
  return db.all(`SELECT * FROM bill WHERE ${where} ORDER BY id DESC LIMIT 20`, values).map((b) => ({
    id: b.id, orderId: b.order_id, invoiceNumber: b.number, businessDate: b.date, total: rupees(b.total), status: b.status, customerName: b.customer_name, customerPhone: b.customer_phone,
  }));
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

// For a printer that draws the QR code itself. guest: { feedback, billLink } of guestLinks.js.
export function qrTexts(db, id, guest) {
  const bill = billOf(db, id);
  const open = bill.status === 'Unpaid' && billing(db).upiId && dueOf(db, bill) > 0;
  return { upi: open ? upiLink(db, id).link : null, review: bill.status === 'Void' ? null : reviewLink(db).reviewUrl, ...guest };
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
