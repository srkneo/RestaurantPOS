import { formatMoney, parseServerDate } from '../../ui/format';
import { lookPath } from './lookParse';

// HELP3: asks the server and turns its facts into sentences in the language on the screen.
const PATIENCE = 8_000;

async function get(path, signal) {
  const stop = new AbortController();
  const end = () => stop.abort();
  const wait = setTimeout(end, PATIENCE);
  signal?.addEventListener('abort', end);
  try {
    const res = await fetch(path, { signal: stop.signal });
    if (res.status === 403) return { state: 'notYours' };
    return res.ok ? await res.json() : { state: 'failed' };
  } catch {
    return { state: 'failed' };
  } finally {
    clearTimeout(wait);
    signal?.removeEventListener('abort', end);
  }
}

export const lookUp = (ask, signal) => get(lookPath(ask), signal);
export const lookUpOne = (thing, topic, signal) => get(`/api/help/look/${thing.kind}/${thing.id}?topic=${topic}`, signal);

// What the line in the list says: "Look up: bill 120".
export function askText(ask, t) {
  const { kind, topic, number, phone, table, name } = ask;
  const key = {
    order: number || table ? 'order' : topic === 'state' ? 'orders' : 'cancelled',
    bill: number ? 'bill' : phone ? 'phone' : { discount: 'discounts', why: 'voids' }[topic] ?? 'bills',
    item: topic === 'price' || topic === 'stock' ? topic : 'state',
  }[kind] ?? kind;
  return t('helpLook.look', { what: t(`helpLook.ask.${key}`, { number: number ?? phone ?? table?.toUpperCase(), name }) });
}

// Today only the time; another day with its date.
export function timeText(value, now = new Date()) {
  const date = parseServerDate(value);
  if (!date) return '';
  const time = date.toLocaleTimeString('en-IN', { timeStyle: 'short' });
  return date.toDateString() === now.toDateString() ? time : `${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${time}`;
}

const count = (value) => Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });

// A sentence of a fact. Without a kitchen screen nothing is "started", so the order is only open.
export function factText(fact, t, kitchen = true) {
  const key = fact.key === 'order.waiting' && !kitchen ? 'order.waitingPlain' : fact.key;
  return t(`helpLook.${key}`, { time: timeText(fact.at), by: fact.by ?? '-', amount: formatMoney(fact.amount), count: count(fact.count), text: fact.text ?? '', reason: fact.reason || '-' });
}

const TYPES = ['Takeaway', 'Delivery', 'Dine-in', 'DineIn'];
// An expense is named by its category, in the language on the screen: "Milk: Amul".
export const expenseName = (name, t) => name.replace(/^(?:Vegetables|Groceries|Milk|Gas|Salary|Rent|Electricity|Repairs|Other)\b/, (category) => t(`expenses.cat.${category}`));
export const thingTitle = (thing, t) => t(`helpLook.thing.${thing.kind}`, { name: thing.kind === 'expense' ? expenseName(thing.name ?? '', t) : thing.name }).trim();
// The table or the name, the total and the time, so that the right one is easy to pick.
export function thingDetails(thing, t) {
  const who = TYPES.includes(thing.who) ? t(`helpLook.type.${thing.who.replace('-in', 'In')}`) : thing.who;
  const table = thing.table && t('helpLook.thing.table', { name: thing.table });
  return [table, who, thing.total != null && formatMoney(thing.total), thing.at && timeText(thing.at)].filter(Boolean).join(' · ');
}

// Where this person sees more of it.
const PAGES = {
  order: '/orders', open: '/orders', bill: '/orders', unpaid: '/orders', table: '/tables /pos', dish: '/admin/menu', ingredient: '/stock',
  product: '/retail/products', sale: '/retail/returns', held: '/retail/billing', removed: '/retail/shifts',
};
export const pagesOf = (kind) => PAGES[kind] ?? '';
