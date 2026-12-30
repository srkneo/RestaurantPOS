// OFFA14c: what the owner gives: buy one get one, coupon codes, a discount for a group of guests, a discount on one category. Rules, messages and
// texts of Modules/Billing/Offers.cs, OfferDiscounts.cs, BuyOneGetOne.cs and CategoryDiscount.cs. A bill has one discount, beside buy one get one.
import { bad, missing, Refusal, text } from './refuse.js';
import { change, insert, one } from './store.js';
import { divide, paise, rupees } from './money.js';
import { businessDate, isDate } from './shop.js';
import { linesOf, orderOf } from './orders.js';
import { customerOf, plainPhone } from './guests.js';

const gone = (message) => { throw new Refusal(404, { message }); };
const percentOf = (amount, percent) => divide(BigInt(amount) * BigInt(paise(percent)), 10000);
const plain = (p) => String(rupees(p));

// ---- buy one get one: of a marked dish (the same size, all lines together) half the pieces are free, without their extras ----
export function bogoOffers(db, ordered) {
  const offers = ordered.map(() => 0);
  const groups = new Map();
  ordered.forEach((l, i) => {
    if (l.free || l.open || l.grams !== null) return;
    const item = one(db, 'SELECT price FROM item WHERE id = ? AND bogo = 1', [l.item_id]);
    if (!item) return;
    const size = l.size_id ? one(db, 'SELECT price FROM item_option WHERE id = ?', [l.size_id]) : null;
    const key = `${l.item_id}:${l.size_id ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), { i, quantity: l.quantity, piece: Math.min((size ?? item).price, l.price) }]);
  });
  groups.forEach((lines) => {
    let free = Math.floor(lines.reduce((sum, l) => sum + l.quantity, 0) / 2);
    lines.forEach(({ i, quantity, piece }) => {
      const take = Math.min(free, quantity);
      offers[i] = take * piece;
      free -= take;
    });
  });
  return offers;
}

// ---- a discount on one category only, with a reason ----
export const inCategory = (db, ordered, id) => ordered.map((l) => one(db, 'SELECT id FROM item WHERE id = ? AND category_id = ?', [l.item_id, id]) !== null);
export function categoryChoice(db, body, ordered) {
  if (body.discountCategoryId == null) return null;
  const category = one(db, 'SELECT id, name FROM category WHERE id = ?', [body.discountCategoryId]) ?? bad('Choose a category of this business.');
  const reason = text(body.discountReason);
  if (!(reason?.length >= 3 && reason.length <= 100)) bad('Give a reason of 3 to 100 characters for a category discount.');
  const lines = inCategory(db, ordered, category.id);
  if (!lines.includes(true)) bad(`No ${category.name} dishes are on this bill.`);
  return { ...category, reason, lines };
}

// ---- coupons ----
const codeOf = (value) => String(value ?? '').trim().toUpperCase();
const orNull = (p) => (p === null ? null : rupees(p));
const couponDto = (c) => ({
  id: c.id, code: c.code, kind: c.kind, value: rupees(c.value), minBill: orNull(c.min_bill), maxDiscount: orNull(c.max_discount), validFrom: c.valid_from, validTo: c.valid_to,
  maxUses: c.max_uses, usedCount: c.used, active: Boolean(c.active),
});
export const coupons = (db) => db.all('SELECT * FROM coupon ORDER BY active DESC, code').map(couponDto);

export function saveCoupon(db, body, id = null) {
  const old = id === null ? null : one(db, 'SELECT * FROM coupon WHERE id = ?', [id]) ?? gone('Coupon not found.');
  const code = codeOf(body.code);
  if (!/^[A-Z0-9]{3,20}$/.test(code)) bad('The code must be 3 to 20 letters and digits, with no spaces.');
  if (one(db, 'SELECT id FROM coupon WHERE code = ? AND id <> ?', [code, id ?? 0])) bad(`Coupon ${code} already exists.`);
  const kind = ['Percent', 'Amount'].find((k) => k.toLowerCase() === String(body.kind ?? '').trim().toLowerCase()) ?? bad('Choose percent off or rupees off.');
  const value = paise(body.value ?? 0);
  if (kind === 'Percent' && !(value > 0 && value <= 10000)) bad('The percent must be above 0 and at most 100.');
  if (kind === 'Amount' && !(value > 0 && value <= 10000000)) bad('The rupees off must be above 0 and at most 100000.');
  const money = (amount) => (amount == null ? null : paise(amount));
  const [least, most] = [money(body.minBill), money(body.maxDiscount)];
  if (least !== null && !(least >= 0 && least <= 100000000)) bad('The smallest bill must be between 0 and 1000000 rupees.');
  if (most !== null && kind === 'Amount') bad('A largest discount is only for percent coupons.');
  if (most !== null && !(most > 0 && most <= 10000000)) bad('The largest discount must be above 0 and at most 100000 rupees.');
  const [from, to] = [body.validFrom || null, body.validTo || null];
  if ([from, to].some((d) => d && !isDate(d))) throw new Refusal(400, null);
  if (from && to && to < from) bad('The last day must be on or after the first day.');
  const uses = body.maxUses ?? null;
  if (uses !== null && !(Number.isInteger(uses) && uses >= 1 && uses <= 1000000)) bad('Uses must be at least 1, or empty for no limit.');
  if (uses !== null && uses < (old?.used ?? 0)) bad(`This coupon was already used ${old.used} times, so uses cannot be lower.`);
  const row = { code, kind, value, min_bill: least, max_discount: most, valid_from: from, valid_to: to, max_uses: uses, active: body.active === false ? 0 : 1 };
  if (old) change(db, 'coupon', id, row);
  return couponDto(one(db, 'SELECT * FROM coupon WHERE id = ?', [old ? id : insert(db, 'coupon', row)]));
}

const NOTHING = 'Nothing is left on this bill to give a discount on.';
const NOT_FREE = 'A coupon or group discount cannot make the whole bill free.';
const dayText = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep');

function couponDiscount(db, code, base, today) {
  if (base <= 0) bad(NOTHING);
  const c = one(db, 'SELECT * FROM coupon WHERE code = ?', [code]) ?? bad(`Coupon ${code} is not valid.`);
  if (!c.active) bad(`Coupon ${code} is turned off.`);
  if (c.valid_from && today < c.valid_from) bad(`Coupon ${code} starts on ${dayText(c.valid_from)}.`);
  if (c.valid_to && today > c.valid_to) bad(`Coupon ${code} ended on ${dayText(c.valid_to)}.`);
  if (c.max_uses !== null && c.used >= c.max_uses) bad(`Coupon ${code} has no uses left.`);
  if (c.min_bill !== null && base < c.min_bill) bad(`Coupon ${code} needs a bill of at least ${plain(c.min_bill)} rupees.`);
  const amount = Math.min(c.kind === 'Percent' ? percentOf(base, rupees(c.value)) : c.value, c.max_discount ?? Infinity);
  if (amount >= base) bad(NOT_FREE);
  return { amount, coupon_id: c.id, coupon_code: c.code };
}

// The button Apply, before the bill is made.
export function checkCoupon(db, query, now) {
  const code = codeOf(query.code) || bad('Enter a coupon code.');
  if (!/^\d+$/.test(query.orderId ?? '') || !one(db, 'SELECT id FROM orders WHERE id = ?', [Number(query.orderId)])) gone('Order not found.');
  const dishes = linesOf(db, orderOf(db, Number(query.orderId)).id).reduce((sum, l) => sum + (l.free ? 0 : l.quantity * l.price), 0);
  return { code, discount: rupees(couponDiscount(db, code, dishes, businessDate(db, now)).amount) };
}

// A coupon or the group of the guest, or null when the bill asks for neither.
export function ownerDiscount(db, body, order, base, now) {
  const code = codeOf(body.couponCode);
  const own = Boolean(body.discountPercent) || Boolean(body.discountAmount) || body.discountCategoryId != null;
  if ([code !== '', Boolean(body.useGroupDiscount), own].filter(Boolean).length > 1) bad("Give one discount on a bill: your own discount, a coupon or the guest's group discount.");
  if (code) return couponDiscount(db, code, base, businessDate(db, now));
  if (!body.useGroupDiscount) return null;
  if (base <= 0) bad(NOTHING);
  if (!plainPhone(order.customer_phone)) bad("Add the guest's mobile number to the order to give their group discount.");
  const group = groupOf(db, order.customer_phone) ?? bad('This guest is not in a customer group.');
  if (group.percent <= 0) bad(`The group ${group.name} has no discount.`);
  const amount = percentOf(base, rupees(group.percent));
  if (amount >= base) bad(NOT_FREE);
  return { amount, group_name: group.name, group_percent: rupees(group.percent) };
}

// A use counts when the bill is paid, and comes back when it is voided.
export function takeUse(db, bill) {
  if (!bill.coupon_id || bill.coupon_counted) return;
  const c = one(db, 'SELECT * FROM coupon WHERE id = ?', [bill.coupon_id]);
  if (!c || (c.max_uses !== null && c.used >= c.max_uses)) bad(`Coupon ${bill.coupon_code} has no uses left. Void this bill and make it again without the coupon.`);
  change(db, 'coupon', c.id, { used: c.used + 1 });
  change(db, 'bill', bill.id, { coupon_counted: 1 });
}
export function giveBackUse(db, bill) {
  if (!bill.coupon_id || !bill.coupon_counted) return;
  db.run('UPDATE coupon SET used = used - 1 WHERE id = ? AND used > 0', [bill.coupon_id]);
  change(db, 'bill', bill.id, { coupon_counted: 0 });
}

// ---- groups of guests ----
const groupDto = (db, g) => ({ id: g.id, name: g.name, discountPercent: rupees(g.percent), guests: one(db, 'SELECT COUNT(*) AS n FROM customer WHERE group_id = ?', [g.id]).n });
const groupOf = (db, phone) => one(db, 'SELECT g.* FROM customer c JOIN guest_group g ON g.id = c.group_id WHERE c.phone = ?', [plainPhone(phone)]);
export const guestGroups = (db) => db.all('SELECT * FROM guest_group ORDER BY name COLLATE NOCASE').map((g) => groupDto(db, g));

export function saveGuestGroup(db, body, id = null) {
  if (id !== null && !one(db, 'SELECT id FROM guest_group WHERE id = ?', [id])) gone('Customer group not found.');
  const name = text(body.name);
  if (!name || name.length > 40) bad('Enter the group name (up to 40 characters).');
  const percent = paise(body.discountPercent ?? 0);
  if (!(percent >= 0 && percent <= 5000)) bad('The group discount must be between 0 and 50 percent.');
  if (db.all('SELECT id, name FROM guest_group').some((g) => g.id !== id && g.name.toLowerCase() === name.toLowerCase())) bad(`A group named ${name} already exists.`);
  if (id !== null) change(db, 'guest_group', id, { name, percent });
  return groupDto(db, one(db, 'SELECT * FROM guest_group WHERE id = ?', [id ?? insert(db, 'guest_group', { name, percent })]));
}

// Its guests stay, without a group.
export function removeGuestGroup(db, id) {
  if (!one(db, 'SELECT id FROM guest_group WHERE id = ?', [id])) missing();
  db.run('UPDATE customer SET group_id = NULL WHERE group_id = ?', [id]);
  db.run('DELETE FROM guest_group WHERE id = ?', [id]);
}

export function putInGroup(db, customerId, body) {
  if (!customerOf(db, customerId)) gone('Guest not found.');
  const groupId = body.groupId ?? null;
  if (groupId !== null && !one(db, 'SELECT id FROM guest_group WHERE id = ?', [groupId])) bad('Choose a customer group of this business.');
  change(db, 'customer', customerId, { group_id: groupId });
  return { customerId, groupId };
}

export function groupOfPhone(db, phone) {
  const g = groupOf(db, phone) ?? missing();
  return { groupId: g.id, name: g.name, discountPercent: rupees(g.percent) };
}
