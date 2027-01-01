import { formatMoney } from '../../ui/format';
import { expenseName, thingTitle } from '../look/lookData';

// HELP4: asks the server for the card, says Yes, and turns the parts of the card into words on the screen.
const PATIENCE = 12_000;

async function send(path, body, signal) {
  const stop = new AbortController();
  const end = () => stop.abort();
  const wait = setTimeout(end, PATIENCE);
  signal?.addEventListener('abort', end);
  try {
    const res = await fetch(path, body === undefined ? { signal: stop.signal } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: stop.signal });
    const said = await res.json().catch(() => null);
    if (res.ok) return said ?? { state: 'failed' };
    if (['pin-required', 'wrong-pin', 'too-many'].includes(said?.code)) return { state: 'pin', code: said.code };
    if (res.status === 403) return { state: 'notYours' };
    return { state: 'failed', message: said?.message };
  } catch {
    return { state: 'failed' };
  } finally {
    clearTimeout(wait);
    signal?.removeEventListener('abort', end);
  }
}

// Only what the server knows; "first" and "missing" are for the screen.
const asked = ({ kind, number, table, name, value, was, to, id, thingKind, line, reason }) => ({ kind, number, table, name, value, was, to, id, thingKind, line, reason });

export const cardOf = (ask, signal) => send('/api/help/change/card', asked(ask), signal);
export const undoCardOf = (change, signal) => send(`/api/help/change/${change.id}/undo/card`, {}, signal);
export const sayYes = (ask, card, { reason, pin, typed }) => send('/api/help/change/do', { ...asked(ask), id: card.thing.id, thingKind: card.thing.kind, stamp: card.stamp, reason, pin, typed });
export const undoYes = (change, card, { to, pin, typed }) => send(`/api/help/change/${change.id}/undo`, { stamp: card.stamp, to, pin, typed });
export const loadChanges = (signal) => send('/api/help/change', undefined, signal);

// The line in the list of the Help box: "Cancel an order: order 45".
export function changeText({ kind, number, table, name, was, value }, t) {
  const what = t(`helpChange.do.${kind}`);
  const about = number ? t(['pay-method', 'purchase-cancel'].includes(kind) ? 'helpChange.what.bill' : 'helpChange.what.order', { number }) : table ? t('helpChange.what.table', { table: table.toUpperCase() }) : null;
  const amount = kind.startsWith('cash-') ? value : was;
  const rest = [name && (kind.startsWith('expense') ? expenseName(name, t) : name), about, amount !== undefined && formatMoney(amount)].filter(Boolean).join(', ');
  return rest ? t('helpChange.line', { what, name: rest }) : what;
}

// A change that was made: "Change a price: Paneer Tikka".
export const madeText = (change, t) => t('helpChange.line', { what: t(`helpChange.do.${change.kind}`), name: thingTitle({ kind: change.thingKind, name: change.name }, t) });

const count = (value) => Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const valueText = (type, value, t) => {
  if (type === 'money') return formatMoney(value);
  if (type === 'count') return count(value);
  return type === 'word' ? t(`helpChange.word.${value}`) : value || '-';
};

// { label, before, after } of one line of the card. A quantity is named by its dish.
export const lineText = (line, t) => ({
  label: line.key === 'quantity' ? line.name : t(`helpChange.label.${line.key}`, { name: line.name ?? '' }),
  before: valueText(line.type, line.before, t),
  after: valueText(line.type, line.after, t),
});

export const refusalText = ({ key, text, amount }, t) => t(`helpChange.no.${key}`, { text: text ?? '', amount: formatMoney(amount), count: count(amount) });
