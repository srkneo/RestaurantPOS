// OFFA19a: stock of the products of a grocery shop: every bill, count, damage and purchase is a line of its own, and what is on hand is their sum. The
// rules and messages of Modules/Retail/RetailStock.cs. Quantities in thousandths.
import { bad, text } from '../refuse.js';
import { change, insert, one } from '../store.js';
import { rupees } from '../money.js';
import { user } from '../staff.js';
import { decimals, FIND, findWith, isLoose, productOf, thousandths } from './shelf.js';

export const MOST = 100000;
export const PICK = 'Pick a reason: expired, damaged, lost, own use or other.';
export const REASONS = ['expired', 'damaged', 'lost', 'own', 'other'];

export function checkQuantity(value, unit, allowZero) {
  const quantity = Number(value);
  if (!(quantity >= 0) || (!allowZero && quantity === 0) || quantity > MOST) bad(allowZero ? 'The quantity must be 0 or more, up to 1,00,000.' : 'The quantity must be more than 0, up to 1,00,000.');
  if (isLoose(unit) ? !decimals(quantity, 3) : !Number.isInteger(quantity)) bad(isLoose(unit) ? 'Use at most 3 decimals for kg and litre.' : 'Pieces and packs are counted in whole numbers.');
  return thousandths(quantity);
}
export const onHand = (db, id) => one(db, 'SELECT COALESCE(SUM(quantity), 0) AS q FROM g_stock WHERE product_id = ?', [id]).q;
// .NET rounds these values half to even: 0.5 kg at 48.55 is 24.28, at 48.57 it is 24.28 too.
export function worth(cost, quantity) {
  const [whole, rest] = [Math.floor((cost * quantity) / 1000), (cost * quantity) % 1000];
  return whole + (rest > 500 || (rest === 500 && whole % 2 === 1) ? 1 : 0);
}
const row = (p, hand) => ({
  productId: p.id, name: p.name, localName: p.local_name, unit: p.unit, onHand: hand / 1000, reorderLevel: p.reorder === null ? null : p.reorder / 1000, low: p.reorder !== null && hand <= p.reorder,
  costPrice: p.cost === null ? null : rupees(p.cost), stockValue: p.cost === null ? 0 : rupees(worth(p.cost, Math.max(hand, 0))),
});
const rowOf = (db, id) => row(productOf(db, id), onHand(db, id));
export const addMove = (db, now, move) => insert(db, 'g_stock', { at: now.toISOString(), who: user(db).name, ...move });

export function stock(db, { q, low }) {
  const words = String(q ?? '').trim();
  return db.all(`SELECT p.*, COALESCE((SELECT SUM(quantity) FROM g_stock s WHERE s.product_id = p.id), 0) AS hand FROM g_product p WHERE p.active = 1 ${words ? `AND ${FIND}` : ''} ORDER BY p.name COLLATE NOCASE, p.id`, words ? findWith(words) : [])
    .map((p) => row(p, p.hand)).filter((r) => low !== 'true' || r.low);
}
export function moves(db, id) {
  productOf(db, id);
  return db.all('SELECT * FROM g_stock WHERE product_id = ? ORDER BY id DESC LIMIT 100', [id]).map((m) => ({
    id: m.id, kind: m.kind, quantity: m.quantity / 1000, retailSaleId: m.sale_id, retailPurchaseId: m.purchase_id, note: m.note, createdAt: m.at, createdBy: m.who, by: m.who, reason: m.reason, costValue: m.cost_value === null ? null : rupees(m.cost_value),
  }));
}
export function count(db, id, body, now) {
  const p = productOf(db, id);
  if (body.counted == null) bad('Type the counted quantity.');
  const counted = checkQuantity(body.counted, p.unit, true);
  const change_ = counted - onHand(db, id);
  if (change_ !== 0) addMove(db, now, { product_id: id, kind: 'count', quantity: change_, note: text(body.note)?.slice(0, 80) ?? null });
  return rowOf(db, id);
}
export function damage(db, id, body, now) {
  const p = productOf(db, id);
  if (body.quantity == null) bad('Type the quantity that is damaged.');
  const quantity = checkQuantity(body.quantity, p.unit, false);
  const [why, reason] = [text(body.note), text(body.reason)?.toLowerCase() ?? null];
  if (reason && !REASONS.includes(reason)) bad(PICK);
  if (!reason && !why) bad('Say why, for example expired or broken pack.');
  if (reason === 'other' && !why) bad('Say what happened when the reason is Other.');
  addMove(db, now, { product_id: id, kind: 'damage', quantity: -quantity, note: why?.slice(0, 80) ?? null, reason: reason ?? 'other', cost_value: p.cost === null ? null : worth(p.cost, quantity) });
  return rowOf(db, id);
}
export function reorder(db, id, { level = null }) {
  const p = productOf(db, id);
  change(db, 'g_product', id, { reorder: level === null ? null : checkQuantity(level, p.unit, true) });
  return rowOf(db, id);
}
