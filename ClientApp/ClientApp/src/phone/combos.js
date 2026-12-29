// OFFA7c: a combo is a normal dish that lists the dishes in it, for the kitchen and the KOT. Same rules and messages as Combos.cs.
import { checkFields, missing } from './refuse.js';
import { insert, one } from './store.js';

const dish = (db, id) => one(db, 'SELECT id FROM item WHERE id = ? AND deleted = 0', [id]) ?? missing();
const partsOf = (db, id) => db.all('SELECT p.*, i.name FROM combo_part p JOIN item i ON i.id = p.part_id WHERE p.combo_id = ? ORDER BY p.id', [id]);

export function combo(db, id) {
  dish(db, id);
  return partsOf(db, id).map((p) => ({ partItemId: p.part_id, name: p.name, quantity: p.quantity }));
}

// "1 x Burger, 1 x Fries, 1 x Cola", or null for a normal dish.
export const includesOf = (db, id) => partsOf(db, id).map((p) => `${p.quantity} x ${p.name}`).join(', ').slice(0, 300) || null;

function problem(db, id, parts) {
  const ids = parts.map((p) => p.partItemId);
  const any = (sql, list) => list.some((x) => one(db, sql, [x]) !== null);
  if (parts.length > 10) return 'A combo can include at most 10 items.';
  if (new Set(ids).size !== ids.length) return 'Each item can be in the combo once; raise its quantity instead.';
  if (parts.some((p) => !Number.isInteger(p.quantity) || p.quantity < 1 || p.quantity > 20)) return 'Quantities are 1 to 20.';
  if (ids.includes(id)) return 'A combo cannot include itself.';
  if (!ids.every((x) => any('SELECT id FROM item WHERE id = ? AND deleted = 0', [x]))) return 'Choose items from this menu.';
  if (any('SELECT id FROM combo_part WHERE combo_id = ?', ids)) return 'A combo cannot include another combo.';
  if (ids.length > 0 && any('SELECT id FROM combo_part WHERE part_id = ?', [id])) return 'This item is part of another combo, so it cannot be a combo itself.';
  return null;
}

export function saveCombo(db, id, body) {
  dish(db, id);
  const parts = body.parts ?? [];
  const wrong = problem(db, id, parts);
  if (wrong) checkFields({ parts: [wrong] });
  db.run('DELETE FROM combo_part WHERE combo_id = ?', [id]);
  parts.forEach((p) => insert(db, 'combo_part', { combo_id: id, part_id: p.partItemId, quantity: p.quantity }));
  return combo(db, id);
}
