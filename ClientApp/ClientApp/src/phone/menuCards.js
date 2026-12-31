// OFFA18: several menus in one shop (Lunch, Bar, Party), each a set of categories, with the checks and messages of Modules/Menu/MenuCards.cs.
import { checkFields, missing, text } from './refuse.js';
import { change, insert, one, read, save } from './store.js';
import { idList } from './options.js';

const NAME_MOST = 40;
const ALL = 'SELECT * FROM menu_card ORDER BY sort, name COLLATE NOCASE';
const dto = (m) => ({ id: m.id, name: m.name, sortOrder: m.sort, isActive: Boolean(m.active), categoryIds: idList(m.category_ids) });
const cardOf = (db, id) => one(db, 'SELECT * FROM menu_card WHERE id = ?', [id]) ?? missing();

export const cards = (db) => ({ menus: db.all(ALL).map(dto), defaultMenuId: read(db, 'default-menu') });
export function posMenus(db) {
  const menus = db.all(ALL).filter((m) => m.active).map(dto).map(({ id, name, categoryIds }) => ({ id, name, categoryIds }));
  const chosen = read(db, 'default-menu');
  return { menus, defaultMenuId: menus.some((m) => m.id === chosen) ? chosen : null };
}
export const categoriesOf = (db, id) => { const card = cardOf(db, Number(id) || 0); return card.active ? idList(card.category_ids) : missing(); };

export function saveCard(db, body, id = null) {
  const now = id === null ? null : cardOf(db, id);
  const errors = {};
  const name = text(body.name) ?? '';
  if (!name) errors.name = ['Name is required.'];
  else if (name.length > NAME_MOST) errors.name = [`Name can be at most ${NAME_MOST} characters.`];
  else if (db.all('SELECT name FROM menu_card WHERE id <> ?', [id ?? 0]).some((m) => m.name.toLowerCase() === name.toLowerCase())) errors.name = ['A menu with this name already exists.'];
  const ids = body.categoryIds ?? [];
  if (new Set(ids).size !== ids.length) errors.categoryIds = ['Each category can be ticked once.'];
  else if (ids.some((c) => !one(db, 'SELECT id FROM category WHERE id = ?', [c]))) errors.categoryIds = ['A category is not on this menu any more. Open the page again.'];
  checkFields(errors);
  const row = { name, sort: Number(body.sortOrder) || 0, active: body.isActive === false ? 0 : 1, category_ids: body.categoryIds == null && now ? now.category_ids : [...ids].sort((a, b) => a - b).join(',') };
  const saved = id ?? insert(db, 'menu_card', row);
  if (id !== null) change(db, 'menu_card', id, row);
  return dto(cardOf(db, saved));
}

// The categories and dishes stay.
export function removeCard(db, id) {
  cardOf(db, id);
  db.run('DELETE FROM menu_card WHERE id = ?', [id]);
  if (read(db, 'default-menu') === id) save(db, 'default-menu', null);
}

export function setDefault(db, { menuId = null }) {
  if (menuId !== null && !one(db, 'SELECT id FROM menu_card WHERE id = ? AND active = 1', [menuId])) checkFields({ menuId: ['Choose a menu that is turned on.'] });
  save(db, 'default-menu', menuId);
  return { defaultMenuId: menuId };
}
