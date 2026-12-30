// OFFA16b: table bookings. Rules and messages of Modules/Reservations/Reservations.cs; days and times are India time.
import { bad, checkFields, missing, text } from './refuse.js';
import { change, insert, one } from './store.js';
import { isDate } from './shop.js';

const MINUTE = 60000;
const SLOT = 90 * MINUTE;
const STATUS = ['Booked', 'Seated', 'Cancelled', 'NoShow'];
const wrong = (field, message) => checkFields({ [field]: [message] });
const LIST = 'SELECT r.*, t.number FROM reservation r LEFT JOIN dining_table t ON t.id = r.table_id';
const dto = (r) => ({ id: r.id, customerName: r.name, phone: r.phone, people: r.people, date: r.date, time: r.time, tableId: r.table_id, tableNumber: r.number, note: r.note, status: r.status, atUtc: r.at.replace('.000Z', 'Z') });
const rowOf = (db, id) => one(db, `${LIST} WHERE r.id = ?`, [id]) ?? missing();

export function reservationsOf(db, date, now) {
  if (date && !isDate(date)) bad('Use date=YYYY-MM-DD.');
  return db.all(`${LIST} WHERE r.date = ? ORDER BY r.time, r.id`, [date || new Date(now.getTime() + 330 * MINUTE).toISOString().slice(0, 10)]).map(dto);
}
// From 30 minutes ago up to the next hours, for the tiles of the tables.
export function upcoming(db, query, now) {
  const minutes = Math.min(Math.max(Number(query.minutes ?? 120) || 0, 15), 1440);
  const at = (more) => new Date(now.getTime() + more * MINUTE).toISOString();
  return db.all(`${LIST} WHERE r.status = 'Booked' AND r.at >= ? AND r.at <= ? ORDER BY r.at`, [at(-30), at(minutes)]).map(dto);
}

function check(db, body, id, now) {
  const [name, phone, note] = [text(body.customerName), text(body.phone), text(body.note)];
  if (!name || name.length > 60) wrong('customerName', "Enter the guest's name (up to 60 characters).");
  if (phone && !/^\+?[\d\s-]{6,20}$/.test(phone)) wrong('phone', 'Enter a phone number with digits only, or leave it empty.');
  if (!(Number.isInteger(body.people) && body.people >= 1 && body.people <= 100)) wrong('people', 'Enter 1 to 100 people.');
  if (!isDate(body.date)) wrong('date', 'Choose a date.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time ?? '')) wrong('time', 'Choose a time.');
  const at = Date.parse(`${body.date}T${body.time}:00+05:30`);
  if (at < now.getTime() - 15 * MINUTE) wrong('time', 'Choose a time that has not passed.');
  if (at > now.getTime() + 365 * 1440 * MINUTE) wrong('date', 'Bookings can be made up to a year ahead.');
  if (note?.length > 200) wrong('note', 'The note can be at most 200 characters.');
  const tableId = body.tableId ?? null;
  if (tableId !== null) {
    const table = one(db, 'SELECT number FROM dining_table WHERE id = ?', [tableId]) ?? wrong('tableId', 'Choose a table of this outlet.');
    const clash = one(db, "SELECT time, name FROM reservation WHERE id <> ? AND table_id = ? AND status = 'Booked' AND at > ? AND at < ? ORDER BY at LIMIT 1", [id ?? 0, tableId, new Date(at - SLOT).toISOString(), new Date(at + SLOT).toISOString()]);
    if (clash) wrong('tableId', `Table ${table.number} is already booked at ${clash.time} for ${clash.name}.`);
  }
  return { name, phone, people: body.people, date: body.date, time: body.time, at: new Date(at).toISOString(), table_id: tableId, note };
}

export const addReservation = (db, body, now) => dto(rowOf(db, insert(db, 'reservation', { ...check(db, body, null, now), status: 'Booked' })));
export function changeReservation(db, id, body, now) {
  if (rowOf(db, id).status !== 'Booked') wrong('status', 'Only a booked reservation can be changed.');
  change(db, 'reservation', id, check(db, body, id, now));
  return dto(rowOf(db, id));
}
// Booked to Seated, Cancelled or NoShow, and back to Booked after a mistake.
export function setReservation(db, id, body) {
  const next = STATUS.find((s) => s.toLowerCase() === String(body.status ?? '').trim().toLowerCase()) ?? wrong('status', 'Choose booked, seated, cancelled or no-show.');
  const now = rowOf(db, id).status;
  if ((now === 'Booked') === (next === 'Booked')) wrong('status', `A ${now} reservation cannot become ${next}.`);
  change(db, 'reservation', id, { status: next });
  return dto(rowOf(db, id));
}
