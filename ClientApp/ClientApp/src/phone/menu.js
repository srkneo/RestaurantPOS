// The menu on the phone: categories and dishes or products, with the same checks and messages as Modules/Menu/MenuEndpoints.cs.
// Sizes, extras and dishes by weight: options.js. Combos: combos.js. Photos: pictures.js.
import { bad, checkFields, missing, text } from './refuse.js';
import { change, insert, one } from './store.js';
import { paise, rupees } from './money.js';
import { indiaTime } from './shop.js';
import { forSale } from './options.js';
import { includesOf } from './combos.js';
import { forgetPhoto } from './pictures.js';

const RATES = [0, 5, 12, 18, 28];
const IN_ORDER = `SELECT i.*, c.name AS category, c.sort AS category_sort, c.opens, c.closes, p.version AS photo, p.credit, p.credit_url FROM item i LEFT JOIN category c ON c.id = i.category_id
  LEFT JOIN picture p ON p.id = i.id
  WHERE i.deleted = 0 ORDER BY CASE WHEN c.id IS NULL THEN 1 ELSE 0 END, c.sort, i.sort, i.name COLLATE NOCASE, i.id`;

export const isOpen = (opens, closes, time) => !opens || !closes || opens === closes || (opens < closes ? time >= opens && time < closes : time >= opens || time < closes);

const common = (i) => ({
  id: i.id, name: i.name, price: rupees(i.price), category: i.category ?? '', categoryId: i.category_id, description: i.description, isVeg: Boolean(i.veg),
  isAvailable: Boolean(i.available), taxRate: i.rate / 100, sortOrder: i.sort, sellUnit: i.unit, isFavorite: Boolean(i.favorite), photoVersion: i.photo,
  shortCode: i.code, buyOneGetOne: Boolean(i.bogo),
});
export const sellable = (db, now) => db.all(IN_ORDER).filter((i) => isOpen(i.opens, i.closes, indiaTime(now)))
  .map((i) => ({ ...common(i), isDeleted: false, outletId: 1, ...forSale(db, i.id), includes: includesOf(db, i.id) }));

const forOwner = (i) => ({ ...common(i), stationId: i.station_id, photoCredit: i.credit, photoCreditUrl: i.credit_url, outsideGst: Boolean(i.outside_gst) });
export const items = (db) => db.all(IN_ORDER).map(forOwner);
const itemOf = (db, id) => one(db, 'SELECT i.*, c.name AS category, p.version AS photo, p.credit, p.credit_url FROM item i LEFT JOIN category c ON c.id = i.category_id LEFT JOIN picture p ON p.id = i.id WHERE i.id = ? AND i.deleted = 0', [id]) ?? missing();

const categoryDto = (c) => ({ id: c.id, name: c.name, sortOrder: c.sort, isActive: Boolean(c.active), availableFrom: c.opens, availableTo: c.closes });
export const categories = (db) => db.all('SELECT * FROM category ORDER BY sort, name COLLATE NOCASE').map(categoryDto);

export function saveCategory(db, body, id = null) {
  if (id !== null && !one(db, 'SELECT id FROM category WHERE id = ?', [id])) missing();
  const errors = {};
  const [opens, closes] = [text(body.availableFrom), text(body.availableTo)];
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if ((opens && !time.test(opens)) || (closes && !time.test(closes))) errors.availablefrom = ['Enter times like 07:00 or 22:30.'];
  else if (Boolean(opens) !== Boolean(closes)) errors.availablefrom = ['Enter both times, or leave both empty to serve all day.'];
  const name = text(body.name);
  if (!name || name.length > 100) errors.name = ['Enter a name of up to 100 characters.'];
  else if (one(db, 'SELECT id FROM category WHERE name = ? AND id <> ?', [name, id ?? 0])) errors.name = ['A category with this name already exists.'];
  checkFields(errors);
  const row = { name, sort: Number(body.sortOrder) || 0, active: body.isActive === false ? 0 : 1, opens, closes };
  const saved = id ?? insert(db, 'category', row);
  if (id !== null) change(db, 'category', id, row);
  return categoryDto(one(db, 'SELECT * FROM category WHERE id = ?', [saved]));
}

// OFFA16c: kitchen stations (Modules/Menu/StationEndpoints.cs), such as Tandoor or Drinks. A dish belongs to one or to none.
const stationDto = (s) => ({ id: s.id, name: s.name, sortOrder: s.sort, isActive: Boolean(s.active) });
export const stations = (db, all) => db.all(`SELECT * FROM station ${all ? '' : 'WHERE active = 1'} ORDER BY sort, name COLLATE NOCASE`).map(stationDto);

export function saveStation(db, body, id = null) {
  if (id !== null && !one(db, 'SELECT id FROM station WHERE id = ?', [id])) missing();
  const name = text(body.name);
  if (!name || name.length > 40) checkFields({ name: ['Enter a name of up to 40 characters.'] });
  if (one(db, 'SELECT id FROM station WHERE name = ? AND id <> ?', [name, id ?? 0])) checkFields({ name: ['A station with this name already exists.'] });
  const row = { name, sort: Number(body.sortOrder) || 0, active: body.isActive === false ? 0 : 1 };
  const saved = id ?? insert(db, 'station', row);
  if (id !== null) change(db, 'station', id, row);
  return stationDto(one(db, 'SELECT * FROM station WHERE id = ?', [saved]));
}

export function saveItem(db, body, id = null) {
  const now = id === null ? null : itemOf(db, id);
  const errors = {};
  const name = text(body.name);
  const price = paise(body.price);
  if (!name || name.length > 100) errors.name = ['Enter a name of up to 100 characters.'];
  if (!(price >= 0 && price <= 10000000)) errors.price = ['Enter a price between 0 and 100000.'];
  if (!RATES.includes(body.taxRate)) errors.taxrate = ['GST rate must be 0, 5, 12, 18 or 28.'];
  if (body.description?.length > 500) errors.description = ['The description can be at most 500 characters.'];
  // Left out = keep the saved code, empty = no code.
  const code = body.shortCode == null ? now?.code ?? null : text(body.shortCode)?.toUpperCase() ?? null;
  if (code && !/^[A-Z0-9]{1,10}$/.test(code)) errors.shortcode = ['A short code is 1 to 10 letters (A-Z) or digits (0-9).'];
  else if (code) {
    const taken = one(db, 'SELECT name FROM item WHERE code = ? AND deleted = 0 AND id <> ?', [code, id ?? 0]);
    if (taken) errors.shortcode = [`Short code ${code} is already used by ${taken.name}.`];
  }
  if (!one(db, 'SELECT id FROM category WHERE id = ?', [body.categoryId ?? 0])) errors.categoryid = ['Choose a category.'];
  if (body.stationId > 0 && !one(db, 'SELECT id FROM station WHERE id = ?', [body.stationId])) errors.stationid = ['Choose a kitchen station from the list.'];
  checkFields(errors);
  const row = {
    name, price, station_id: body.stationId > 0 ? body.stationId : null, category_id: body.categoryId, description: text(body.description), veg: body.isVeg ? 1 : 0, available: body.isAvailable === false ? 0 : 1,
    ...(body.sellUnit != null && { unit: ['kg', 'litre'].includes(body.sellUnit) ? body.sellUnit : 'piece' }),
    ...(body.buyOneGetOne != null && { bogo: body.buyOneGetOne ? 1 : 0 }),
    rate: body.taxRate * 100, sort: Number(body.sortOrder) || 0, code, outside_gst: (body.outsideGst ?? Boolean(now?.outside_gst)) ? 1 : 0,
  };
  const saved = id ?? insert(db, 'item', row);
  if (id !== null) change(db, 'item', id, row);
  return forOwner(itemOf(db, saved));
}

export function setAvailable(db, id, available) {
  itemOf(db, id);
  change(db, 'item', id, { available: available ? 1 : 0 });
  return forOwner(itemOf(db, id));
}

export function setFavorite(db, id, favorite) {
  const item = itemOf(db, id);
  if (favorite && !item.favorite && one(db, 'SELECT COUNT(*) AS n FROM item WHERE favorite = 1 AND deleted = 0').n >= 24) bad('You can have up to 24 favourite dishes. Remove one first.');
  change(db, 'item', id, { favorite: favorite ? 1 : 0 });
  return { id, isFavorite: Boolean(favorite) };
}

// Old bills keep the dish they were made with, so it is only hidden.
export function removeItem(db, id) {
  itemOf(db, id);
  change(db, 'item', id, { deleted: 1, available: 0, code: null });
  forgetPhoto(db, id);
}
