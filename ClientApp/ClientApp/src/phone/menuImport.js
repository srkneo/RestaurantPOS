// SCANOFF1: many dishes at once, from a file (works without internet) or from photos of the menu card. Rules and messages of
// Modules/Menu/MenuImportEndpoints.cs and MenuDraftRules. The photos are read on our server (online.js); here the dishes are only marked and saved.
import { Refusal } from './refuse.js';
import { insert, one } from './store.js';
import { paise, rupees } from './money.js';

const MOST = 300;
const RATES = [0, 5, 12, 18, 28];
const low = (value) => value.toLowerCase();
const fit = (value, most) => {
  const text = String(value ?? '').split(/\s+/).filter(Boolean).join(' ');
  return text.length <= most ? text : text.slice(0, most).trimEnd();
};

function clean(items) {
  const seen = new Set();
  const rows = [];
  items.forEach((i) => {
    const row = { category: fit(i.category, 100) || 'Other', name: fit(i.name, 100), price: rupees(paise(i.price ?? 0)), isVeg: Boolean(i.isVeg), description: fit(i.description, 500) || null };
    const key = low(`${row.category}\n${row.name}`);
    if (!row.name || !(i.price >= 0 && i.price <= 100000) || seen.has(key) || rows.length === MOST) return;
    seen.add(key);
    rows.push(row);
  });
  return rows;
}
const onMenu = (db) => new Set(db.all('SELECT name FROM item WHERE deleted = 0').map((i) => low(i.name.trim())));

// What our server read from the photos: which dishes are on the menu of this phone already.
export function scanned(db, body) {
  const names = onMenu(db);
  return { items: clean(Array.isArray(body.items) ? body.items : []).map((i) => ({ ...i, alreadyOnMenu: names.has(low(i.name)) })), scansLeftToday: body.scansLeftToday ?? 0 };
}

function problems(body) {
  if (!Array.isArray(body.items) || !body.items.length) return ['Choose at least one item to add.'];
  if (body.items.length > MOST) return [`Add at most ${MOST} items at a time.`];
  const found = RATES.includes(body.taxRate ?? 5) ? [] : ['GST rate must be 0, 5, 12, 18 or 28.'];
  body.items.forEach((item, i) => {
    if (found.length >= 20) return;
    const name = String(item.name ?? '').trim();
    if (!name || name.length > 100) found.push(`Row ${i + 1}: enter a name of up to 100 characters.`);
    if (String(item.category ?? '').trim().length > 100) found.push(`Row ${i + 1}: the category can be at most 100 characters.`);
    if (!((item.price ?? 0) >= 0 && (item.price ?? 0) <= 100000)) found.push(`Row ${i + 1}: enter a price between 0 and 100000.`);
    if (String(item.description ?? '').length > 500) found.push(`Row ${i + 1}: the description can be at most 500 characters.`);
  });
  return found;
}

export function importMenu(db, body) {
  const wrong = problems(body);
  if (wrong.length) throw new Refusal(400, { errors: { items: wrong } });
  const names = onMenu(db);
  const categories = new Map();
  db.all('SELECT id, name FROM category ORDER BY id').forEach((c) => { if (!categories.has(low(c.name.trim()))) categories.set(low(c.name.trim()), c.id); });
  let place = one(db, 'SELECT MAX(0, COALESCE(MAX(sort), 0)) AS last FROM category').last;
  const [before, last] = [categories.size, new Map()];
  let created = 0;
  clean(body.items).forEach((row) => {
    if (names.has(low(row.name))) return;
    names.add(low(row.name));
    if (!categories.has(low(row.category))) categories.set(low(row.category), insert(db, 'category', { name: row.category, sort: place += 1, active: 1 }));
    const id = categories.get(low(row.category));
    const sort = (last.get(id) ?? one(db, 'SELECT COALESCE(MAX(sort), 0) AS last FROM item WHERE category_id = ?', [id]).last) + 1;
    last.set(id, sort);
    insert(db, 'item', { name: row.name, price: paise(row.price), category_id: id, description: row.description, veg: row.isVeg ? 1 : 0, available: 1, rate: (body.taxRate ?? 5) * 100, sort });
    created += 1;
  });
  return { created, skipped: body.items.length - created, categoriesCreated: categories.size - before };
}
