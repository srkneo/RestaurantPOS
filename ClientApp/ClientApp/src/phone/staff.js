// OFFA17: the people who work with this phone. Each opens the app with the own PIN; what a person may do is in rights.json, the same as on the
// server. A cashier needs the PIN of a manager or the owner for a void, a credit note, a free dish ... (Modules/Billing/ApprovalService.cs).
import { bad, checkFields, missing, Refusal, text } from './refuse.js';
import { change, insert, note, one, read, save } from './store.js';
import { owner } from './shop.js';
import rights from './rights.json';

export const ROLES = ['admin', 'manager', 'cashier', 'waiter'];
const MANAGERS = ['admin', 'manager'];
const MOST_WRONG = 5;
const WAIT = 15 * 60000;

// Who has the phone in the hand. The engine says it before each call (setUser); an advance order that comes due by itself is the owner's.
const NOW = new WeakMap();
const ownerOf = (db) => ({ id: 0, name: owner(db).name, role: 'admin' });
export const setUser = (db, person) => NOW.set(db, person);
export const user = (db) => NOW.get(db) ?? ownerOf(db);
export const isManager = (db) => MANAGERS.includes(user(db).role);

// session.get(): false, true for the owner, or the number of a person. Somebody who was switched off is out at once.
export function personOf(db, session) {
  const open = session.get();
  if (!open) return null;
  return open === true ? ownerOf(db) : one(db, 'SELECT id, name, role FROM person WHERE id = ? AND active = 1', [open]);
}

// The PIN pages work out one proof with the salt of the shop, so a PIN alone says who it is. That is why no two people have the same PIN.
export function byProof(db, proof) {
  if (!proof) return null;
  if (read(db, 'pin')?.proof === proof) return ownerOf(db);
  return one(db, 'SELECT id, name, role FROM person WHERE proof = ? AND active = 1', [proof]);
}
export const havePins = (db) => one(db, 'SELECT id FROM person LIMIT 1') !== null;
export const isKey = (value) => typeof value === 'string' && /^[0-9a-f]{32,128}$/.test(value);
export const TAKEN = 'Somebody else already uses this PIN. Choose a different one.';

const EVERYBODY = new Set(rights.everybody);
const TILL = new Set(rights.till);
const MANAGER = new Set(rights.manager);
export function may(role, address) {
  if (role === 'admin' || EVERYBODY.has(address)) return true;
  if (TILL.has(address)) return role !== 'waiter';
  return role === 'manager' && MANAGER.has(address);
}

const dto = (p) => ({ id: p.id, name: p.name, role: p.role, isActive: Boolean(p.active) });
export const people = (db) => db.all('SELECT * FROM person ORDER BY active DESC, name COLLATE NOCASE').map(dto);

export function savePerson(db, body, id = null) {
  const now = id === null ? null : one(db, 'SELECT * FROM person WHERE id = ?', [id]) ?? missing();
  const pin = read(db, 'pin');
  if (!pin) bad('Choose a PIN for yourself first.');
  const errors = {};
  const name = text(body.name);
  if (!name || name.length > 100) errors.name = ['Enter a name of up to 100 characters.'];
  if (!ROLES.includes(body.role)) errors.role = [`Choose one of: ${ROLES.join(', ')}.`];
  const proof = body.proof ?? now?.proof;
  const active = body.isActive === false ? 0 : 1;
  if (!isKey(proof) || (body.proof != null && body.salt !== pin.salt)) errors.pin = ['Choose a PIN of 4 to 6 digits.'];
  else if (pin.proof === proof || one(db, 'SELECT id FROM person WHERE proof = ? AND id <> ? AND active = 1', [proof, id ?? 0])) errors.pin = [TAKEN];
  checkFields(errors);
  const row = { name, role: body.role, active, proof };
  const saved = id ?? insert(db, 'person', row);
  if (id !== null) change(db, 'person', id, row);
  return dto(one(db, 'SELECT * FROM person WHERE id = ?', [saved]));
}

// A wrong PIN is counted although the call is refused: the engine does `keep` after it took everything else back.
function byPin(db, proof, now) {
  const tries = read(db, 'approve-wait') ?? { wrong: 0, until: 0 };
  const wrong = tries.until > now.getTime() ? tries.wrong : 0;
  if (wrong >= MOST_WRONG) throw new Refusal(429, { message: 'Too many wrong PINs. Wait 15 minutes and try again.', code: 'too-many' });
  const person = byProof(db, proof);
  if (!person || !MANAGERS.includes(person.role)) {
    const no = new Refusal(403, { message: 'Wrong manager PIN.', code: 'wrong-pin' });
    no.keep = () => save(db, 'approve-wait', { wrong: wrong + 1, until: now.getTime() + WAIT });
    throw no;
  }
  save(db, 'approve-wait', { wrong: 0, until: 0 });
  return person.name;
}

// Who allows it: the person with the phone, or the manager whose PIN came along (install.js makes approverProof from it).
export function approver(db, body, now, needs = 'A manager PIN is needed for this.') {
  if (isManager(db)) return user(db).name;
  if (!body.approverProof) throw new Refusal(403, { message: needs, code: 'pin-required' });
  return byPin(db, body.approverProof, now);
}
export function approveReprint(db, body, now) {
  if (body.action !== 'reprint') bad('Unknown action.');
  const approvedBy = byPin(db, body.approverProof, now);
  note(db, 'Approve', 'Bill', body.billId ?? '', { approval: `reprint approved by ${approvedBy}` });
  return { approvedBy };
}

// An open item (not on the menu) needs a manager PIN from a cashier; a waiter cannot add one.
export function allowOpenItems(db, body, now) {
  if (!Array.isArray(body.items) || !body.items.some((l) => l.openName != null || l.openPrice != null)) return;
  if (user(db).role === 'waiter') throw new Refusal(403, { message: 'Only a cashier, manager or the owner can add an open item.', code: 'not-allowed' });
  const by = approver(db, body, now);
  if (!isManager(db)) note(db, 'Approve', 'Order', 'open-item', { approval: `Open item allowed by ${by}` });
}

export const approvalRules = (db) => ({ reprintNeedsPin: read(db, 'reprint-pin') !== false });
export function saveApprovalRules(db, body) { save(db, 'reprint-pin', body.reprintNeedsPin === true); return approvalRules(db); }
export const discountLimit = (db) => ({ cashierMaxDiscountPercent: read(db, 'discount-limit') });
export function saveDiscountLimit(db, { cashierMaxDiscountPercent: most = null }) {
  if (most !== null && !(most >= 0 && most <= 100)) checkFields({ cashiermaxdiscountpercent: ['Enter 0 to 100, or leave it empty for no limit.'] });
  save(db, 'discount-limit', most);
  return discountLimit(db);
}
export function checkDiscount(db, orderId, body, discount, base, now) {
  const most = read(db, 'discount-limit');
  if (most === null || discount * 100 <= most * base || isManager(db)) return;
  const by = approver(db, body, now);
  note(db, 'Approve', 'KitchenOrder', orderId, { approval: `Discount of ${Math.round((discount * 10000) / base) / 100}% (cashier limit ${most}%) allowed by ${by}` });
}
