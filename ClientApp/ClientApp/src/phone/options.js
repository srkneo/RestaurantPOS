// OFFA7a: sizes, extras, add-on groups and dishes sold by weight, with the rules, messages and texts of MenuOptions.cs and MenuAddOnGroups.cs.
import { bad, checkFields, missing, Refusal, text } from './refuse.js';
import { change, insert, next, one } from './store.js';
import { divide, paise, rupees } from './money.js';

const MOST = { sizes: 10, extras: 20, groups: 10, choices: 30, sizePrices: 10, pick: 20, perLine: 40, grams: 100000 };
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const twoDecimals = (n) => typeof n === 'number' && n >= 0 && n <= 100000 && Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
const itemHere = (db, id) => one(db, 'SELECT id FROM item WHERE id = ? AND deleted = 0', [id]) ?? missing();

// The names and prices of a list of rows; "Row 2: ..." as on the server.
function rowProblems(rows, more = () => []) {
  const names = [];
  return rows.flatMap((r, i) => {
    const row = `Row ${i + 1}`;
    const name = text(r.name) ?? '';
    const found = [];
    if (!name) found.push(`${row}: enter a name.`);
    else if (name.length > 40) found.push(`${row}: keep the name under 40 characters.`);
    else if (names.some((n) => same(n, name))) found.push(`${row}: ${name} is there twice.`);
    else names.push(name);
    if (!twoDecimals(r.price)) found.push(`${row}: enter a price between 0 and 100000 (at most 2 decimals).`);
    return [...found, ...more(r, row)];
  });
}

// ---- sizes and extras of one dish: item_option, kind size or extra ----
const optionDto = (o) => ({ id: o.id, name: o.name, price: rupees(o.price), isAvailable: Boolean(o.available) });
const optionsOf = (db, itemId) => db.all('SELECT * FROM item_option WHERE item_id = ? ORDER BY sort, id', [itemId]);

export function itemOptions(db, id) {
  itemHere(db, id);
  return forSale(db, id);
}

export function saveOptions(db, id, body) {
  itemHere(db, id);
  const errors = {};
  const [sizes, extras] = [body.variants ?? [], body.addOns ?? []];
  [['variants', sizes, MOST.sizes, 'sizes'], ['addOns', extras, MOST.extras, 'extras']].forEach(([field, rows, most, what]) => {
    const found = [...(rows.length > most ? [`At most ${most} ${what}.`] : []), ...rowProblems(rows)];
    if (found.length) errors[field] = found;
  });
  checkFields(errors);
  [['size', sizes], ['extra', extras]].forEach(([kind, rows]) => {
    const old = optionsOf(db, id).filter((o) => o.kind === kind);
    old.filter((o) => !rows.some((r) => r.id === o.id)).forEach((o) => db.run('DELETE FROM item_option WHERE id = ?', [o.id]));
    rows.forEach((r, sort) => {
      const row = { name: text(r.name), price: paise(r.price), available: r.isAvailable === false ? 0 : 1, sort };
      if (old.some((o) => o.id === r.id)) change(db, 'item_option', r.id, row); else insert(db, 'item_option', { item_id: id, kind, ...row });
    });
  });
  return itemOptions(db, id);
}

// ---- add-on groups (Crust, Toppings), made once for many dishes; the choices are kept as one text in their group ----
const groupRow = (g) => ({ ...g, choices: JSON.parse(g.choices) });
const groupDto = (g, itemIds = null) => ({
  id: g.id, name: g.name, minChoices: g.least, maxChoices: g.most, isAvailable: Boolean(g.available),
  choices: g.choices.map((c) => ({ id: c.id, name: c.name, price: rupees(c.price), isAvailable: c.available, sizePrices: c.sizes.map((s) => ({ size: s.size, price: rupees(s.price) })) })),
  usedBy: itemIds?.length ?? 0, menuItemIds: itemIds,
});
const usedBy = (db, id) => db.all('SELECT g.item_id FROM item_group g JOIN item i ON i.id = g.item_id AND i.deleted = 0 WHERE g.group_id = ? ORDER BY g.item_id', [id]).map((r) => r.item_id);
const groupOf = (db, id) => groupRow(one(db, 'SELECT * FROM choice_group WHERE id = ?', [id]) ?? missing());

export const groups = (db) => db.all('SELECT * FROM choice_group ORDER BY sort, id').map((g) => groupDto(groupRow(g), usedBy(db, g.id)));
export const group = (db, id) => groupDto(groupOf(db, id), usedBy(db, id));

function sizePriceProblems(choice, row) {
  const sizes = choice.sizePrices ?? [];
  const names = [];
  return [...(sizes.length > MOST.sizePrices ? [`${row}: at most ${MOST.sizePrices} size prices.`] : []), ...sizes.flatMap((s) => {
    const size = text(s.size) ?? '';
    const found = [];
    if (!size || size.length > 40) found.push(`${row}: enter the size name (up to 40 characters).`);
    else if (names.some((n) => same(n, size))) found.push(`${row}: size ${size} is there twice.`);
    else names.push(size);
    if (!twoDecimals(s.price)) found.push(`${row}: enter the ${size} price between 0 and 100000 (at most 2 decimals).`);
    return found;
  })];
}

export function saveGroup(db, body, id = null) {
  const old = id === null ? null : groupOf(db, id);
  const errors = {};
  const name = text(body.name);
  const [least, most, choices] = [body.minChoices ?? 0, body.maxChoices ?? 0, body.choices ?? []];
  if (!name) errors.name = ['Enter a group name.'];
  else if (name.length > 40) errors.name = ['Keep the group name under 40 characters.'];
  else if (db.all('SELECT id, name FROM choice_group').some((g) => g.id !== id && same(g.name, name))) errors.name = [`There is already a group called ${name}.`];
  if (!(least >= 0 && least <= MOST.pick)) errors.minChoices = [`Min is 0 to ${MOST.pick}.`];
  if (!(most >= 1 && most <= MOST.pick)) errors.maxChoices = [`Max is 1 to ${MOST.pick}.`];
  else if (most < least) errors.maxChoices = ['Max must be at least Min.'];
  const problems = rowProblems(choices, sizePriceProblems);
  if (choices.length === 0 || choices.length > MOST.choices) problems.unshift(`Add 1 to ${MOST.choices} choices.`);
  else if (least > choices.length) problems.unshift(`Min ${least} is more than the ${choices.length} choices.`);
  if (problems.length) errors.choices = problems;
  checkFields(errors);
  const known = new Set(old?.choices.map((c) => c.id));
  const row = {
    name, least, most, available: body.isAvailable === false ? 0 : 1,
    // delete: a choice that is sent twice keeps its number only once.
    choices: JSON.stringify(choices.map((c) => ({
      id: known.delete(c.id) ? c.id : next(db, 'choice'), name: text(c.name), price: paise(c.price), available: c.isAvailable !== false,
      sizes: (c.sizePrices ?? []).map((s) => ({ size: text(s.size), price: paise(s.price) })),
    }))),
  };
  if (old) change(db, 'choice_group', id, row);
  return group(db, old ? id : insert(db, 'choice_group', { ...row, sort: one(db, 'SELECT COUNT(*) AS n FROM choice_group').n }));
}

export function removeGroup(db, id) {
  groupOf(db, id);
  db.run('DELETE FROM item_group WHERE group_id = ?', [id]);
  db.run('DELETE FROM choice_group WHERE id = ?', [id]);
}

export function groupsOnItem(db, id) {
  itemHere(db, id);
  return { groupIds: db.all('SELECT group_id FROM item_group WHERE item_id = ? ORDER BY sort, id', [id]).map((r) => r.group_id) };
}

export function putGroupsOnItem(db, id, body) {
  itemHere(db, id);
  const wanted = [...new Set(body.groupIds ?? [])];
  if (wanted.length > MOST.groups) checkFields({ groupIds: [`At most ${MOST.groups} add-on groups on a dish.`] });
  if (!wanted.every((g) => one(db, 'SELECT id FROM choice_group WHERE id = ?', [g]))) throw new Refusal(404, { message: 'An add-on group is not on the menu.' });
  db.run('DELETE FROM item_group WHERE item_id = ?', [id]);
  wanted.forEach((g, sort) => insert(db, 'item_group', { item_id: id, group_id: g, sort }));
  return groupsOnItem(db, id);
}

// ---- what the counter gets for a dish, and what an order line costs ----
const liveGroups = (db, itemId) => db.all('SELECT g.* FROM item_group l JOIN choice_group g ON g.id = l.group_id WHERE l.item_id = ? AND g.available = 1 ORDER BY l.sort, l.id', [itemId]).map(groupRow);
export function forSale(db, itemId) {
  const all = optionsOf(db, itemId);
  const of = (kind) => all.filter((o) => o.kind === kind).map(optionDto);
  return { variants: of('size'), addOns: of('extra'), groups: liveGroups(db, itemId).map((g) => groupDto(g)) };
}

const money = (p) => rupees(p).toFixed(2);
const measureText = (grams, unit) => {
  const [small, large] = unit === 'litre' ? ['ml', 'L'] : ['g', 'kg'];
  return grams < 1000 ? `${grams} ${small}` : `${grams / 1000} ${large}`;
};
// 1.0005 kg is 1001 g: the text of the number says what was typed.
const gramsOf = (amount) => Math.round(/e/i.test(String(amount)) ? amount * 1000 : Number(`${amount}e3`));

function weighed(item, line, name, price) {
  if (item.unit === 'piece') {
    if (line.measure != null) bad(`${item.name} is sold by the piece.`);
    return { name, price, grams: null };
  }
  if (!(line.measure > 0 && line.measure * 1000 <= MOST.grams)) bad(`Enter how much ${item.name} (more than 0, at most 100 ${item.unit}).`);
  const grams = gramsOf(line.measure);
  if (grams <= 0) bad(`Enter how much ${item.name}.`);
  return { name: `${name} (${measureText(grams, item.unit)})`, price: divide(BigInt(price) * BigInt(grams), 1000), grams };
}

function pickChoices(db, item, size, ids) {
  const mine = liveGroups(db, item.id);
  const wanted = [...new Set(ids ?? [])];
  if (wanted.length > MOST.perLine) bad(`Too many choices for ${item.name}.`);
  wanted.forEach((id) => {
    const choice = mine.flatMap((g) => g.choices).find((c) => c.id === id) ?? bad(`A choice made for ${item.name} is not on the menu.`);
    if (!choice.available) bad(`${choice.name} is not available now.`);
  });
  const picked = mine.map((g) => ({ ...g, taken: g.choices.filter((c) => wanted.includes(c.id)) }));
  picked.forEach((g) => {
    if (g.taken.length < g.least) bad(`Choose ${g.least === g.most ? '' : 'at least '}${g.least} ${g.name} for ${item.name}.`);
    if (g.taken.length > g.most) bad(`Choose at most ${g.most} ${g.name} for ${item.name}.`);
  });
  const taken = picked.flatMap((g) => g.taken);
  return {
    ids: taken.map((c) => c.id), texts: picked.filter((g) => g.taken.length).map((g) => `${g.name}: ${g.taken.map((c) => c.name).join(' & ')}`),
    price: taken.reduce((sum, c) => sum + ((size && c.sizes.find((s) => same(s.size, size.name))) || c).price, 0),
  };
}

// Name, price and texts of one order line, always from the menu; a price that a screen sends is never used.
export function priceLine(db, item, line) {
  const all = optionsOf(db, item.id);
  const sizes = all.filter((o) => o.kind === 'size');
  const size = sizes.find((s) => s.id === line.variantId) ?? null;
  if (sizes.length === 0 && line.variantId != null) bad(`${item.name} has no sizes.`);
  if (sizes.length > 0 && !size) bad(`Choose a size for ${item.name}.`);
  if (size && !size.available) bad(`${item.name} (${size.name}) is sold out.`);
  const base = weighed(item, line, size ? `${item.name} (${size.name})` : item.name, size ? size.price : item.price);
  const wanted = [...new Set(line.addOnIds ?? [])];
  if (wanted.length > MOST.extras) bad(`Too many extras for ${item.name}.`);
  wanted.forEach((id) => {
    const extra = all.find((o) => o.kind === 'extra' && o.id === id) ?? bad(`An extra chosen for ${item.name} is not on the menu.`);
    if (!extra.available) bad(`${extra.name} is not available now.`);
  });
  const extras = all.filter((o) => o.kind === 'extra' && wanted.includes(o.id));
  const choices = pickChoices(db, item, size, line.choiceIds);
  const words = [...extras.map((e) => (e.price > 0 ? `${e.name} (+${money(e.price)})` : e.name)), ...choices.texts].join(', ');
  return {
    name: base.name, price: base.price + extras.reduce((sum, e) => sum + e.price, 0) + choices.price, grams: base.grams, size_id: size?.id ?? null,
    extra_ids: extras.map((e) => e.id).join(',') || null, choice_ids: choices.ids.join(',') || null, options: words.length > 500 ? `${words.slice(0, 499)}…` : words || null,
  };
}

export const idList = (list) => (list ? list.split(',').map(Number) : []);
// The name on the bill: the dish with its size and extras, at most 100 characters.
export function billName(line) {
  const name = line.options ? `${line.name} + ${line.options}` : line.name;
  return name.length <= 100 ? name : `${name.slice(0, 99)}…`;
}
