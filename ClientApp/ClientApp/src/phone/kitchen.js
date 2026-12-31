// OFFA12 (owner, 28 Dec 2026): the kitchen screen on a second phone over the hotspot of the shop phone, without internet. KitchenServer.kt gives
// that phone its page and passes on only what is in this file: no names, phone numbers, prices, bills or settings go to the kitchen.
import { bad, conflict, missing } from './refuse.js';
import { change, one, read, save } from './store.js';
import { businessDate, counterSettings, store } from './shop.js';
import { stations } from './menu.js';
import { callToken, isSettled, linesOf, SETTLED, setStatus } from './orders.js';

const MINUTE = 60000;
const STEPS = { Received: ['Preparing', 'Ready'], Preparing: ['Ready'], Ready: ['Preparing', 'Completed'] };

export const kitchenOn = (db) => read(db, 'kitchen')?.on === true;

// A paid order is finished at once, as long as no kitchen still has to cook it.
export function finishPaid(db, order, now) {
  if (['Completed', 'Cancelled'].includes(order.status)) return;
  if (!kitchenOn(db) || ['Ready', 'Served'].includes(order.status)) setStatus(db, order.id, 'Completed', null, now);
}

export function setKitchen(db, body, now) {
  save(db, 'kitchen', { on: body.on === true });
  // Nobody cooks from the screen any more: paid orders that waited for it are done.
  if (body.on !== true) db.all(`SELECT * FROM orders WHERE status IN ('Received', 'Preparing', 'Ready') AND id IN (${SETTLED})`).forEach((o) => setStatus(db, o.id, 'Completed', null, now));
  return { on: kitchenOn(db) };
}

// The button Order handed over in the bill window (TableBoard.Done on the server).
export function handedOver(db, id, now) {
  const order = one(db, 'SELECT * FROM orders WHERE id = ?', [id]) ?? missing();
  if (order.status === 'Cancelled') conflict('This order is cancelled.');
  if (!isSettled(db, id)) conflict('Take the payment first.');
  if (order.status !== 'Completed') setStatus(db, id, 'Completed', null, now);
  if (order.table_id !== null && order.freed_at === null) change(db, 'orders', id, { freed_at: now.toISOString() });
  return { done: true };
}

const shownInKitchen = (now, minutes) => (o) => o.status !== 'Ready' || now.getTime() - Date.parse(o.ready_at) < minutes * MINUTE;

// seconds and not a time of day: the clock of the other phone can be wrong.
export function kitchenOrders(db, now) {
  const list = db.all("SELECT * FROM orders WHERE date = ? AND status IN ('Received', 'Preparing', 'Ready') ORDER BY id", [businessDate(db, now)]);
  const set = counterSettings(db);
  return {
    shop: store(db).restaurantName, lateAfter: set.lateAfterMinutes, stations: stations(db).map(({ id, name }) => ({ id, name })), sound: set.tokenSound, voice: set.tokenVoiceLanguage,
    orders: list.filter(shownInKitchen(now, set.readyTokenMinutes)).map((o) => ({
      id: o.id, token: o.token, table: o.table_id === null ? null : one(db, 'SELECT number FROM dining_table WHERE id = ?', [o.table_id])?.number ?? null, status: o.status, version: o.version, settled: isSettled(db, o.id), called: o.called_at,
      seconds: Math.max(0, Math.round((now.getTime() - Date.parse(o.status === 'Ready' ? o.ready_at : o.created_at)) / 1000)),
      items: linesOf(db, o.id).map((l) => ({ name: l.name, options: l.options, includes: l.includes, quantity: l.quantity, note: l.note, round: l.round, station: l.station_id })),
    })),
  };
}

export function kitchenStep(db, id, body, now) {
  if (!kitchenOn(db)) bad('The kitchen screen is turned off.');
  const order = one(db, 'SELECT * FROM orders WHERE id = ? AND date = ?', [id, businessDate(db, now)]) ?? missing();
  if (body.status === 'Call') return { token: callToken(db, id, now).tokenNumber, status: order.status };
  if (order.version !== body.version) conflict('This order was changed on another screen.');
  if (!STEPS[order.status]?.includes(body.status)) bad(`Cannot change status from ${order.status} to ${body.status}`);
  if (body.status === 'Completed' && !isSettled(db, id)) bad('This order is not paid yet.');
  setStatus(db, id, body.status, null, now);
  return { token: order.token, status: body.status };
}
