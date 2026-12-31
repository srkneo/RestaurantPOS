import { norm, tokensOf } from '../helpSearch';
import { ABLE, APP, AROUND, HOW, KNOWN, LEFT, MANY, NUMBER, ON_HOLD, OPEN, PAID, REJECTED, REMOVED, SOLD_OUT, TOKEN, UNITS, UNPAID, VOID, WHICH, WHO, WHY } from './lookWords';

// HELP3: reads a typed question and says what to look up, or null when it is a question about the software. Our own code: the
// number, the table and the name come from here and never from an AI.
// { kind, topic, number, table, name, day, first, over }. first: nothing else can be meant, so it stands above the ready answers.
// over: also above an answer that knows this very question ("who gave discount"): the name is worth more than the way to it.
const plainDigits = (text) => text.replace(/[૦-૯]/g, (d) => String(d.charCodeAt(0) - 0x0AE6)).replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
const LONGEST = 6; // more digits than this are a phone, a barcode or a card

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// The business day starts at 4 in the morning. A date that is still to come was last year.
function dayOf(text, tokens, now) {
  const today = new Date(now.getTime() - 4 * 3600_000);
  const back = (days) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days));
  if (tokens.some((t) => t.word === 'yesterday' || t.raw === 'kal' || t.raw === norm('कल') || t.raw === norm('કાલે'))) return { day: back(1), rest: text };
  const at = text.match(/\b(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?\b/) ?? text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(\d{4}))?\b/i);
  if (!at) return { rest: text };
  const month = /^\d/.test(at[2]) ? Number(at[2]) : MONTHS.indexOf(at[2].toLowerCase()) + 1;
  const year = at[3] ? Number(at[3].padStart(4, '20')) : today.getFullYear();
  let date = new Date(year, month - 1, Number(at[1]));
  if (date.getMonth() !== month - 1) return { rest: text };
  if (!at[3] && date > today) date = new Date(year - 1, month - 1, Number(at[1]));
  return { day: iso(date), rest: text.replace(at[0], ' ') };
}

const has = (tokens, set) => tokens.some((t) => set.has(t.raw));
const isNumberWord = (t) => NUMBER.has(t.raw) || NUMBER.has(t.word);
const is = (tokens, ...words) => tokens.some((t) => words.includes(t.word));

const isHow = (tokens) => tokens.some((t) => HOW.has(t.raw) && (t.raw !== 'how' || !has(tokens, MANY)));

function topicOf(tokens) {
  if (is(tokens, 'discount')) return 'discount';
  if (is(tokens, 'cancel') || has(tokens, VOID) || has(tokens, WHY) || has(tokens, REJECTED)) return has(tokens, WHO) ? 'who' : 'why';
  if (is(tokens, 'paid', 'pay', 'owe', 'money') || has(tokens, UNPAID) || has(tokens, PAID)) return 'paid';
  return has(tokens, WHO) ? 'who' : 'state';
}

const SUBJECTS = [['bill', (t) => t.word === 'bill' || t.raw === 'invoice'], ['table', (t) => t.word === 'table'], ['order', (t) => t.word === 'order' || TOKEN.has(t.raw)]];
const subjectOf = (token) => SUBJECTS.find(([, fits]) => fits(token))?.[0];

// "Bill no. 120", "order #45", "table A5", "120 number nu bill": the number, and the word that it belongs to.
function numbered(tokens) {
  for (const [n, token] of tokens.entries()) {
    const table = /^[a-z]{0,2}\d{1,3}$/.test(token.raw);
    const digits = /^\d+$/.test(token.raw) && token.raw.length <= LONGEST && Number(token.raw) > 0;
    if ((!digits && !table) || (tokens[n + 1] && UNITS.has(tokens[n + 1].raw)) || (tokens[n - 1] && /^(rs|₹)$/.test(tokens[n - 1].raw))) continue;
    const near = (list) => { for (const t of list) { if (subjectOf(t)) return subjectOf(t); if (!isNumberWord(t) && !AROUND.has(t.raw)) return null; } return null; };
    const kind = near(tokens.slice(0, n).reverse()) ?? near(tokens.slice(n + 1, n + 4));
    if (kind === 'table') return { kind, table: token.raw, at: n };
    if (kind && digits) return { kind, number: String(Number(token.raw)), at: n };
  }
  return null;
}

// What is left when the words around it are gone is the name, as typed.
function nameOf(tokens, more) {
  const left = tokens.filter((t) => !AROUND.has(t.raw) && !MANY.has(t.raw) && !HOW.has(t.raw) && !more(t));
  if (left.length === 0 || left.length > 6 || left.every((t) => /^\d+$/.test(t.raw)) || left.some((t) => APP.has(t.raw) || KNOWN.has(t.word) || [WHO, WHY, WHICH].some((set) => set.has(t.raw)))) return null;
  return left.map((t) => t.raw).join(' ');
}

function named(tokens) {
  const price = (t) => t.word === 'price' || ['cost', 'costs'].includes(t.raw);
  const stock = (t) => t.word === 'stock' || LEFT.has(t.raw) || (t.word === 'owe' && !/^ow/.test(t.raw) && has(tokens, MANY));
  const soldOut = (t) => SOLD_OUT.has(t.raw) || t.raw === 'sold' || t.raw === 'out';
  if (has(tokens, ABLE)) return null;
  if (tokens.some(stock)) return { topic: 'stock', name: nameOf(tokens, (t) => stock(t) || t.raw === 'in') };
  if (tokens.some(price)) return { topic: 'price', name: nameOf(tokens, price) };
  if (has(tokens, SOLD_OUT) || (is(tokens, 'finish') && tokens.some((t) => t.raw === 'sold'))) return { topic: 'state', name: nameOf(tokens, soldOut) };
  // "How much is the paneer tikka?", "samosa kitne ka hai": a short question with a name.
  if (has(tokens, MANY) && tokens.length <= 7 && !['many', 'ketla', 'કેટલા'].some((w) => tokens.some((t) => t.raw === norm(w)))) return { topic: 'price', name: nameOf(tokens, () => false) };
  return null;
}

// Questions without a number: a list, or the box asks which one.
function unnumbered(tokens) {
  const [who, why, which] = [has(tokens, WHO), has(tokens, WHY), has(tokens, WHICH) || has(tokens, MANY)];
  const [bill, order] = [is(tokens, 'bill') || tokens.some((t) => t.raw === 'invoice'), tokens.some((t) => t.word === 'order' || TOKEN.has(t.raw))];
  const not = is(tokens, 'not');
  if (bill && has(tokens, ON_HOLD)) return { kind: 'held', topic: 'state', first: which, over: which };
  if (who && order && has(tokens, REMOVED)) return { kind: 'order', topic: 'who', first: true, over: true };
  if (who && has(tokens, REMOVED) && !is(tokens, 'staff', 'user', 'password')) return { kind: 'removed', topic: 'who', first: true, over: true };
  if (bill && ((not && is(tokens, 'paid', 'pay')) || has(tokens, UNPAID) || is(tokens, 'owe'))) {
    const many = which || tokens.some((t) => t.raw === 'bills');
    return { kind: many ? 'unpaid' : 'bill', topic: 'paid', first: many, over: which };
  }
  if (is(tokens, 'discount') && who && !is(tokens, 'change', 'add')) return { kind: 'bill', topic: 'discount', first: true, over: true };
  if (bill && has(tokens, VOID) && (who || why)) return { kind: 'bill', topic: 'why', first: true };
  if (bill && is(tokens, 'paid') && !why) return { kind: 'bill', topic: 'paid', first: false };
  if (order && which && (has(tokens, OPEN) || is(tokens, 'open', 'owe'))) return { kind: 'open', topic: 'state', first: true, over: true };
  if (order && (who || why) && ((is(tokens, 'cancel') && !not) || has(tokens, REJECTED))) return { kind: 'order', topic: who ? 'who' : 'why', first: true, over: who };
  return null;
}

// The only number of a sentence that can be the number of an order or a bill, or null.
export function numberIn(text) {
  const tokens = tokensOf(plainDigits(String(text ?? '')));
  const numbers = tokens.filter((t, n) => /^\d+$/.test(t.raw) && t.raw.length <= LONGEST && Number(t.raw) > 0 && !(tokens[n + 1] && UNITS.has(tokens[n + 1].raw)));
  return numbers.length === 1 ? String(Number(numbers[0].raw)) : null;
}

// "Bill of 98250 12345", "mobile 2345 nu bill": the bills of a guest, by the mobile number or its last digits.
const PHONE = /(?<!\d)(?:\+?91[ -]?)?([6-9]\d{4})[ -]?(\d{5})(?!\d)/;
function phoneIn(typed) {
  const at = typed.match(PHONE);
  const tokens = tokensOf(at ? typed.replace(at[0], ' ') : typed);
  if (!is(tokens, 'bill') || isHow(tokens) || has(tokens, ABLE)) return null;
  const last = !at && is(tokens, 'phone') ? tokens.filter((t) => /^\d+$/.test(t.raw)) : [];
  const phone = at ? at[1] + at[2] : last.length === 1 && last[0].raw.length >= 4 && last[0].raw.length <= 10 ? last[0].raw : null;
  // "Send the bill to 98250 12345" is something else.
  const others = tokens.filter((t) => !AROUND.has(t.raw) && !isNumberWord(t) && !/^\d+$/.test(t.raw) && !['bill', 'phone', 'customer', 'find', 'last', 'old', 'show'].includes(t.word) && !WHICH.has(t.raw) && !['with', 'ending', 'digits'].includes(t.raw));
  return phone && others.length === 0 ? { kind: 'bill', topic: 'state', phone, first: true, over: true } : null;
}

export function readLook(text, now = new Date()) {
  const typed = plainDigits(String(text ?? '').normalize('NFC')).slice(0, 200);
  // A whole bill number says it all: "INV/26-27/000120".
  const whole = typed.match(/[a-z0-9-]{1,8}\/\d\d-\d\d\/\d{1,10}/i);
  if (whole) return { kind: 'bill', topic: topicOf(tokensOf(typed.replace(whole[0], ' '))), number: whole[0].toUpperCase(), first: true };
  const guest = phoneIn(typed);
  if (guest) return guest;
  const { day, rest } = dayOf(typed, tokensOf(typed), now);
  const tokens = tokensOf(rest);
  if (tokens.length === 0 || tokens.length > 16) return null;
  const hit = numbered(tokens);
  if (hit) {
    const { at, ...what } = hit;
    // "How do I cancel order 45?" and "print bill 120 again" are about the software; the look-up is offered below the answers.
    const others = tokens.filter((t, n) => n !== at && !subjectOf(t) && !AROUND.has(t.raw) && !isNumberWord(t) && ![WHO, WHY, WHICH, MANY, REJECTED, OPEN, PAID, UNPAID].some((set) => set.has(t.raw))
      && !['paid', 'pay', 'owe', 'money', 'discount', 'not', 'come', 'give', 'take', 'today', 'yesterday', 'tomorrow', 'free', 'finish'].includes(t.word));
    const asks = has(tokens, WHO) || has(tokens, WHY);
    const extra = others.filter((t) => !(asks && (t.word === 'cancel' || VOID.has(t.raw))));
    const able = has(tokens, ABLE) || isHow(tokens);
    return { ...what, topic: topicOf(tokens), ...(day && { day }), first: !able && extra.length === 0 };
  }
  if (isHow(tokens)) return null;
  const list = has(tokens, ABLE) ? null : unnumbered(tokens);
  if (list) return { ...list, ...(day && { day }) };
  const item = named(tokens);
  return item?.name ? { kind: 'item', ...item, first: true } : null;
}

// May this person ask it here? The same roles and features as on the pages; the server checks again.
export function mayLook({ kind, topic, phone }, { roles, has: on, keys }) {
  const role = (...list) => list.some((r) => roles.includes(r));
  const retail = keys !== null && on('retail');
  const food = keys === null || !retail || on('tables') || on('stock');
  const [till, keeper] = [role('admin', 'manager', 'cashier'), role('admin', 'manager')];
  switch (kind) {
    case 'order': case 'open': return food;
    case 'table': return food && on('tables');
    case 'bill': return till && (!phone || food);
    case 'unpaid': return food && till;
    case 'held': return retail && till;
    case 'removed': return retail && keeper;
    default: return topic === 'stock' ? (retail && till) || (on('stock') && role('admin', 'manager', 'cashier', 'kitchen')) : food || (retail && till);
  }
}

export function lookPath({ kind, topic, number, phone, table, name, day }) {
  const query = new URLSearchParams(Object.entries({ topic, number, phone, table, name, day }).filter(([, value]) => value));
  return `/api/help/look/${kind}?${query}`;
}
