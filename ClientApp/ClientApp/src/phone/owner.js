// OFFA3: the first set-up, and the PIN that opens the app. The page sends only a proof worked out from the PIN (pin.js), never the PIN itself;
// the phone keeps the proof. After five wrong tries it waits a minute, then two, four ... at most an hour.
import { bad, Refusal, text } from './refuse.js';
import { insert, one, read, save } from './store.js';
import { store } from './shop.js';
import { isMoved } from './backup.js';
import { STARTER_MENUS } from './starterMenus.js';
import { paise } from './money.js';
import { saveTable } from './tables.js';
import { byProof, havePins, isKey, personOf, TAKEN, user } from './staff.js';

const TRIES = 5;
const MOST_WAIT = 3600000;
const pinOf = (db) => read(db, 'pin');
const waitUntil = (db) => read(db, 'pin-wait')?.until ?? 0;

export const isSetUp = (db) => read(db, 'set-up') !== null;
export const isLocked = (db, session) => Boolean(pinOf(db)) && !personOf(db, session);

// FINGER1: the finger opens the app instead of the PIN, unless the owner switched it off.
const fingerOn = (db) => read(db, 'finger')?.on !== false;
export function setFinger(db, body, session) {
  if (isLocked(db, session) || user(db).role !== 'admin') throw new Refusal(403, { message: 'Open the app first.' });
  save(db, 'finger', { on: body.on === true });
}

export function phoneState(db, session, now) {
  const pin = pinOf(db);
  return {
    setUp: Boolean(read(db, 'set-up')), locked: isLocked(db, session), salt: pin?.salt ?? null, shop: store(db).restaurantName,
    waitSeconds: Math.max(0, Math.ceil((waitUntil(db) - now.getTime()) / 1000)), moved: isMoved(db), finger: fingerOn(db),
  };
}

function savePin(db, body) {
  if (!isKey(body.salt) || !isKey(body.proof)) bad('Choose a PIN of 4 to 6 digits.');
  // The PINs of the staff are worked out with the same salt.
  if (havePins(db) && body.salt !== pinOf(db).salt) bad('Open this page again.');
  const other = byProof(db, body.proof);
  if (other && other.id !== 0) bad(TAKEN);
  save(db, 'pin', { salt: body.salt, proof: body.proof });
  save(db, 'pin-wait', { wrong: 0, until: 0 });
}

function addStarterMenu(db, type) {
  if (one(db, 'SELECT id FROM item LIMIT 1')) return;
  const categories = new Map();
  (STARTER_MENUS[type] ?? []).forEach(([category, name, price, veg = true], i) => {
    if (!categories.has(category)) categories.set(category, insert(db, 'category', { name: category, sort: categories.size * 10, active: 1 }));
    insert(db, 'item', { name, price: paise(price), category_id: categories.get(category), veg: veg ? 1 : 0, available: 1, rate: 500, sort: i });
  });
}

// These shops serve at tables; the others start as a quick counter. Both can change it in the settings.
const WITH_TABLES = { restaurant: { tables: 6, first: 'DineIn' }, cafe: { tables: 4, first: 'Takeaway' } };
function addTables(db, type) {
  const { tables, first } = WITH_TABLES[type] ?? {};
  if (!tables) return;
  save(db, 'outlet', { ...read(db, 'outlet'), dineInEnabled: true, defaultOrderType: first });
  for (let n = 1; n <= tables; n += 1) saveTable(db, { tableNumber: String(n), sortOrder: n });
}

export function setUp(db, body, session, now) {
  if (read(db, 'set-up')) throw new Refusal(409, { message: 'This phone is already set up.' });
  const name = text(body.name);
  if (!name || name.length > 100) bad('Enter the name of your business.');
  if (body.type !== 'grocery' && !Object.hasOwn(STARTER_MENUS, body.type)) bad('Choose what kind of business it is.');
  const mobile = String(body.mobile ?? '').replace(/[\s-]+/g, '').replace(/^(\+91|0(?=\d{10}$))/, '');
  if (!/^[6-9]\d{9}$/.test(mobile)) bad('Enter a 10-digit mobile number.');
  savePin(db, body);
  save(db, 'store', { ...read(db, 'store'), restaurantName: name, phone: mobile });
  save(db, 'set-up', { type: body.type, mobile, at: now.toISOString() });
  addTables(db, body.type);
  if (body.sample !== false) addStarterMenu(db, body.type);
  session.set(true);
}

// Gives true or the refusal instead of throwing it: a wrong try must be written down, and a throw would take it back.
export function unlock(db, body, session, now) {
  const wait = read(db, 'pin-wait') ?? { wrong: 0, until: 0 };
  if (wait.until > now.getTime()) return { status: 429, body: { code: 'wait', waitSeconds: Math.ceil((wait.until - now.getTime()) / 1000) } };
  const person = pinOf(db) ? byProof(db, body.proof) : { id: 0 };
  if (!person) {
    const wrong = wait.wrong + 1;
    const rest = wrong < TRIES ? 0 : Math.min(60000 * 2 ** (wrong - TRIES), MOST_WAIT);
    save(db, 'pin-wait', { wrong, until: rest ? now.getTime() + rest : 0 });
    return { status: 403, body: { code: 'wrong-pin', waitSeconds: rest / 1000 } };
  }
  save(db, 'pin-wait', { wrong: 0, until: 0 });
  session.set(person.id || true);
  return { status: 200, body: { ok: true } };
}

// Android asked for the finger and it was right (FingerOpen.kt): session.finger says so, once.
export function fingerOpen(db, session) {
  const right = session.finger === true;
  session.finger = false;
  if (!right || !fingerOn(db)) throw new Refusal(403, { code: 'no-finger' });
  save(db, 'pin-wait', { wrong: 0, until: 0 });
  session.set(true);
}

// A new PIN: from inside the app, or after Android itself asked for the phone's own lock (OfflineActivity.confirmOwner).
export function newPin(db, body, session) {
  if ((isLocked(db, session) || user(db).role !== 'admin') && !session.confirmed) throw new Refusal(403, { message: 'Confirm with the lock of this phone first.' });
  savePin(db, body);
  session.confirmed = false;
  session.set(true);
}
