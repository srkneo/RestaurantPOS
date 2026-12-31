import { ASKS } from './helpAsks';
import { cleanQuestion } from './helpMessage';
import { search } from './helpSearch';
import { mayLook, numberIn } from './look/lookParse';

// HELP2: the AI helper only picks one of our answers. It gets the typed question and the titles of the answers that fit best (20,
// "titles" in help-ai.json, in English), and gives back one id, or none. Whatever goes wrong, the box shows what its own search found and says nothing about it.
const MOST_ASKS = 4;
// The server ends earlier (4 seconds online, 8 on a shop PC); this is for a connection that hangs.
const PATIENCE = 10_000;
const byId = new Map(ASKS.map((a) => [a.id, a]));

// How many titles the AI gets; 0 = there is no AI helper now.
export async function aiTitles() {
  try {
    const res = await fetch('/api/help/ai');
    const said = res.ok ? await res.json() : null;
    return said?.on === true ? said.titles : 0;
  } catch {
    return 0;
  }
}

// The options of a question back that this person may see.
export const optionsOf = (ask, help, may) => ask.options.filter((o) => help.byId.has(o.id) && may(help.byId.get(o.id)));

// HELP3: a question with a number that our own rules did not understand may also be about one order or bill. The AI then only says
// which of the two; the number is the one that was typed.
export const LOOKS = [
  { id: 'look-order', kind: 'order', title: 'Look up this order: what happened with it, who took it, why it was cancelled' },
  { id: 'look-bill', kind: 'bill', title: 'Look up this bill: is it paid, who gave the discount, why it was cancelled' },
];
const looksFor = (text, who) => (who && numberIn(text) ? LOOKS.filter((l) => mayLook(l, who)) : []);

// What the AI may choose from: the best answers, then the questions back between answers that are among them.
export function choicesFor(help, text, { may, bonus, titles, who }) {
  const answers = search(help.index, text, { may, bonus, limit: titles, loose: true });
  const found = new Set(answers.map((a) => a.id));
  const asks = ASKS.map((ask) => ({ ask, options: optionsOf(ask, help, may) }))
    .map(({ ask, options }) => ({ ask, count: options.length, hits: options.filter((o) => found.has(o.id)).length }))
    .filter(({ count, hits }) => count > 1 && hits > 1).sort((a, b) => b.hits - a.hits).slice(0, MOST_ASKS).map(({ ask }) => ask);
  return [...[...answers, ...asks].map((a) => ({ id: a.id, title: a.q.en })), ...looksFor(text, who).map(({ id, title }) => ({ id, title }))];
}

// { answer }, { ask, options }, { look }, { none: true }, or null = no help from the AI this time.
export async function askAi(help, text, { may, bonus, titles, who, signal }) {
  const choices = choicesFor(help, text, { may, bonus, titles, who });
  if (choices.length === 0) return { none: true };
  const stop = new AbortController();
  const end = () => stop.abort();
  const wait = setTimeout(end, PATIENCE);
  signal?.addEventListener('abort', end);
  try {
    const res = await fetch('/api/help/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: cleanQuestion(text), choices }), signal: stop.signal });
    if (!res.ok) return null;
    const { state, id } = await res.json();
    if (state === 'none') return { none: true };
    if (state !== 'found' || !choices.some((c) => c.id === id)) return null;
    const look = LOOKS.find((l) => l.id === id);
    if (look) return { look: { kind: look.kind, topic: 'state', number: numberIn(text) } };
    if (byId.has(id)) return { ask: byId.get(id), options: optionsOf(byId.get(id), help, may) };
    const answer = help.byId.get(id);
    return answer && may(answer) ? { answer } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(wait);
    signal?.removeEventListener('abort', end);
  }
}
