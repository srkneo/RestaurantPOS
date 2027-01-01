import { tokensOf } from '../helpSearch';
import { readMoney } from './changeMoney';
import { AND, AROUND, ASKS, AVAILABLE, BECAUSE, DO, DONE, ENDING, HOLD, MANY, MOVE, NEVER, NEVER_RAW, NOT_A_THING, OFF, ON, POLITE, RELATIVE, SET, SOLD_OUT, TO, TURN } from './changeWords';

// HELP4: reads a typed wish ("cancel order 45", "paneer no bhav 220 karo") and says which change is meant, or null. Our own code:
// the number, the name and the new value come from here and never from an AI. When it is not sure it gives null, or leaves out what
// it does not know (missing), and the box asks. The server makes the card; nothing is done before Yes.
// { kind, number, table, name, value, was, to, reason, missing, first }
const plainDigits = (text) => text.replace(/[૦-૯]/g, (d) => String(d.charCodeAt(0) - 0x0AE6)).replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
const NUMBER = /(?<![\p{L}\p{M}\p{N}])\d+(?:,\d{2,3})*(?:\.\d+)?(?![\p{L}\p{M}\p{N}])/gu;
const TABLE_NAME = /^[a-z]{1,2}\d{1,3}$/;

// Words and numbers in their order; "1,250.50" is one number.
function read(text) {
  const parts = [];
  let at = 0;
  for (const m of text.matchAll(NUMBER)) {
    parts.push(...tokensOf(text.slice(at, m.index)), { raw: m[0], word: '#', value: Number(m[0].replaceAll(',', '')) });
    at = m.index + m[0].length;
  }
  return [...parts, ...tokensOf(text.slice(at))];
}

const isOrder = (t) => t.word === 'order' || t.word === 'token';
const isTable = (t) => t.word === 'table';
const isNumber = (t) => t.word === '#';
const isLink = (t) => t.word === 'number' || ['no', 'num', 'nambar', 'nu', 'ni', 'na', 'of', 'the', 'નંબર', 'नंबर'].includes(t.raw);

// Which number belongs to the word order or table; the others are free (a new price, a quantity, the other table).
function refs(tokens) {
  const near = (list) => {
    for (const t of list) {
      if (isOrder(t)) return 'order';
      if (isTable(t)) return 'table';
      if (!isLink(t)) return null;
    }
    return null;
  };
  const hits = tokens.map((t, at) => ({ t, at })).filter(({ t }) => isNumber(t) || TABLE_NAME.test(t.raw))
    .map(({ t, at }) => ({ at, raw: t.raw, value: t.value, of: near(tokens.slice(0, at).reverse()) ?? (tokens[at + 1]?.word === 'number' ? near(tokens.slice(at + 1, at + 5)) : null) }));
  const [orders, tables] = ['order', 'table'].map((kind) => hits.filter((h) => h.of === kind));
  // "paneer t1" is a name with a number in it, not a table.
  return { orders, tables, free: hits.filter((h) => !h.of && h.value !== undefined), hits };
}

const has = (tokens, set) => tokens.some((t) => set.has(t.raw));
const is = (tokens, ...list) => tokens.some((t) => list.includes(t.word));
const whole = (value) => Number.isInteger(value) && value > 0 && value < 1_000_000;

// What is left when the words around it are gone is the name.
function nameOf(tokens, ...drop) {
  const bare = (t) => t.raw.replace(ENDING, '');
  const left = tokens.filter((t) => !isNumber(t) && !AROUND.has(t.raw) && !AROUND.has(bare(t)) && !DO.has(t.raw) && !SET.has(t.raw) && !TO.has(t.raw) && !['change', 'make', 'number'].includes(t.word) && !drop.some((d) => d(t)));
  if (left.length > 6) return null;
  return left.map(bare).join(' ');
}

function move(tokens, { orders, tables, free, hits }) {
  if (!(has(tokens, MOVE) || is(tokens, 'shift') || (is(tokens, 'change') && is(tokens, 'table'))) || !(is(tokens, 'table') || orders.length > 0) || orders.length > 1) return null;
  const named = hits.filter((h) => !h.of && h.value === undefined);
  const places = [...tables, ...free, ...named].sort((a, b) => a.at - b.at);
  const before = (h) => tokens[h.at - 1]?.word === 'table' ? tokens[h.at - 2]?.raw : tokens[h.at - 1]?.raw;
  const what = { kind: 'order-move', ...(orders[0] && { number: orders[0].raw }) };
  if (orders.length === 1) return places.length > 1 ? null : places.length === 0 ? { ...what, missing: 'to' } : { ...what, to: places[0].raw };
  if (places.length === 0 || places.length > 2) return null;
  if (places.length === 1) return before(places[0]) === 'to' ? { ...what, to: places[0].raw } : { ...what, table: places[0].raw, missing: 'to' };
  const [from, to] = before(places[0]) === 'to' && before(places[1]) !== 'to' ? [places[1], places[0]] : places;
  return { ...what, table: from.raw, to: to.raw };
}

const isVerb = (t) => t.word === 'cancel' || t.word === 'remove';
const wants = (tokens) => is(tokens, 'change', 'make') || has(tokens, SET) || has(tokens, DO) || tokens.some((t, n) => t.raw === 'to' && isNumber(tokens[n + 1] ?? {}));

// One dish of an order, or the whole order.
function order(tokens, { orders, tables, free, hits }) {
  if (orders.length + tables.length > 1 || (orders.length + tables.length === 0 && !tokens.some(isOrder))) return null;
  const ref = { ...(orders[0] && { number: orders[0].raw }), ...(tables[0] && { table: tables[0].raw }) };
  if (orders[0] && !whole(orders[0].value)) return null;
  const off = tokens.some(isVerb);
  const quantity = (t) => t.word === 'quantity';
  const name = nameOf(tokens, isOrder, isTable, isVerb, quantity, (t) => hits.some((h) => h.of && h.raw === t.raw));
  if (name === null) return null;
  if (off && free.length > 0) return null;
  if (off && !name) return { kind: 'order-cancel', ...ref, open: orders.length + tables.length === 0 };
  if (orders.length + tables.length === 0 || (!off && !wants(tokens) && !is(tokens, 'quantity'))) return null;
  if (off) return { kind: 'order-quantity', ...ref, name, value: 0 };
  // "Change order 45" is for the order window.
  if (free.length === 0) return name && is(tokens, 'quantity') ? { kind: 'order-quantity', ...ref, name, missing: 'value' } : null;
  if (free.length > 1 || !Number.isInteger(free[0].value) || !name) return null;
  // "Change chicken 65 in order 45": the number may be the name. Only "to 3", "3 karo" or the word quantity make it a quantity.
  const sure = is(tokens, 'quantity', 'make') || has(tokens, DO) || has(tokens, SET) || tokens[free[0].at - 1]?.raw === 'to';
  return sure ? { kind: 'order-quantity', ...ref, name, value: free[0].value } : null;
}

const pricey = (t) => t.word === 'price' && !['mehnga', 'mehngi', 'sasta', 'sasti', 'cheaper', 'costlier'].includes(t.raw);

function thing(tokens, { free, hits }) {
  const flat = tokens.map((t) => t.raw).join(' ');
  const soldOut = has(tokens, SOLD_OUT) || /\b(?:sold|stock) out\b|\bout of stock\b/.test(flat);
  const name = nameOf(tokens, (t) => pricey(t) || isVerb(t) || SOLD_OUT.has(t.raw) || AVAILABLE.has(t.raw) || TURN.has(t.raw) || OFF.has(t.raw) || ON.has(t.raw) || t.word === 'close' || t.word === 'start' || t.word === 'stop'
    || t.word === 'stock' || (soldOut && ['sold', 'out'].includes(t.raw)));
  if (name === null || hits.some((h) => h.of) || tokens.some((t) => NOT_A_THING.has(t.word) || NOT_A_THING.has(t.raw))) return null;
  const number = (kind) => {
    if (free.length > 1) return null;
    return { kind, name, ...(free.length === 1 ? { value: free[0].value } : { missing: 'value' }) };
  };
  if (tokens.some(pricey)) return wants(tokens) && name ? number('price') : null;
  if (!name) return null;
  if (soldOut) return free.length === 0 && (wants(tokens) || tokens.some((t) => t.raw === 'mark')) ? { kind: 'soldout', name } : null;
  if (is(tokens, 'stock')) return free.length === 1 && (wants(tokens) || has(tokens, TO)) ? number('stock') : null;
  if (free.length > 0) return null;
  const turned = has(tokens, TURN);
  if ((has(tokens, AVAILABLE) && wants(tokens)) || (turned && has(tokens, ON)) || /\bstart selling\b/.test(flat)) return { kind: 'available', name };
  if ((turned && has(tokens, OFF)) || /\bstop selling\b/.test(flat) || (is(tokens, 'close') && has(tokens, DO))) return { kind: 'off', name };
  return tokens.some((t) => t.word === 'remove') ? { kind: 'remove', name } : null;
}

export function readChange(text) {
  let typed = ` ${plainDigits(String(text ?? '').normalize('NFC')).slice(0, 200)} `;
  if (/\?|%|(?:^|\s)-\s?\d|\bdo (?:i|you|we)\b/i.test(typed)) return null;
  const why = typed.match(BECAUSE);
  if (why) typed = typed.slice(0, why.index);
  const plain = typed.replace(POLITE, ' ');
  const money = readMoney(plain, read, nameOf);
  if (money) {
    const { open, ...what } = money;
    return { ...what, ...(why && what.kind !== 'pay-method' && { reason: why[1].trim().slice(0, 200) }), first: !open && !what.missing };
  }
  const tokens = read(plain);
  if (tokens.length < 2 || tokens.length > 16 || has(tokens, ASKS) || has(tokens, DONE) || has(tokens, MANY)) return null;
  const found = refs(tokens);
  let hit;
  if (is(tokens, 'bill')) {
    // The dishes and the total of a bill are never changed here; one on hold is not a bill yet.
    if (!has(tokens, HOLD) || !tokens.some(isVerb) || found.hits.length > 0) return null;
    const name = nameOf(tokens, isVerb, (t) => t.word === 'bill' || t.word === 'customer' || HOLD.has(t.raw) || t.raw === 'list');
    if (name === null) return null;
    hit = { kind: 'held-remove', ...(name && { name }) };
  } else {
    hit = move(tokens, found);
    const forbidden = tokens.some((t) => (NEVER.has(t.word) || NEVER_RAW.has(t.raw)) && !isOrder(t) && !(hit && t.word === 'shift'));
    if (forbidden || has(tokens, RELATIVE)) return null;
    const about = found.orders.length > 0 || found.tables.length > 0 || tokens.some(isOrder);
    // Two orders, or a list of names: one at a time.
    if (has(tokens, AND) && (about || found.free.length > 1)) return null;
    if (!hit) hit = about ? order(tokens, found) : thing(tokens, found);
  }
  if (!hit) return null;
  const { open, ...what } = hit;
  const reason = why && hit.kind === 'order-cancel' ? { reason: why[1].trim().slice(0, 200) } : {};
  return { ...what, ...reason, first: !open && !what.missing && (what.kind !== 'order-move' || Boolean(what.number || what.table)) && (what.kind !== 'held-remove' || Boolean(what.name)) };
}

// May this person do it here, and what does it mean in this shop? The same roles and features as on the pages; the server checks again.
export function mayChange(ask, { roles, has: on, keys }) {
  const role = (...list) => list.some((r) => roles.includes(r));
  const retail = keys !== null && on('retail');
  const food = keys === null || !retail || on('tables') || on('stock');
  const [till, keeper] = [role('admin', 'manager', 'cashier'), role('admin', 'manager')];
  // "Switch off tea": a dish is sold out for now, a product goes off the counter.
  const kind = ask.kind === 'off' ? (food ? 'soldout' : 'remove') : ask.kind;
  const may = {
    'order-cancel': food && till, 'order-move': food && on('tables') && (till || role('waiter')), 'order-quantity': food && (till || role('waiter')),
    price: keeper, soldout: keeper && food, available: keeper, remove: keeper, stock: keeper && retail, 'held-remove': till && retail,
    'pay-method': till, expense: till && on('expenses'), 'expense-remove': till && on('expenses'), 'khata-takeback': keeper && retail, 'purchase-cancel': keeper && retail, 'cash-in': till && retail, 'cash-out': till && retail,
  }[kind];
  return may ? { ...ask, kind } : null;
}

// "Undo", "changes made here": the list with Undo on each line.
export const asksForList = (text) => /^\s*(?:undo|undo it|undo last|undo last change|changes|changes made here|my changes|what did i change|pachhu lavo|pachu lavo|wapas lao|પાછું લાવો|અહીં કરેલા ફેરફાર|ફેરફાર|અનડુ|बदलाव|यहाँ किए बदलाव|वापस लाओ|अनडू)\s*[.!]?\s*$/i.test(String(text ?? ''));
