import { asksForList, mayChange, readChange } from '../change/changeParse';
import { mayLook, readLook } from '../look/lookParse';
import { COMMANDS, HINTS } from './commandTable';

// HELP5: "/" or the first letters of a command give a list to pick from; "cancel order: 45" is a picked command with what was typed
// behind it. The sentence that comes out goes to the same code that reads a typed question or wish, so a command can do nothing more.
const CHANGERS = ['admin', 'manager', 'cashier', 'waiter'];
const STAFF = [...CHANGERS, 'kitchen'];
const namesOf = (c) => [c.en, c.gu, c.hi];
const wordsOf = (c) => [...namesOf(c), ...c.also.split('; ')];
const plain = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trimStart();
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');

// The longest name first: "cancel supplier bill" is not "cancel".
const byLength = (list) => list.sort((a, b) => b.name.length - a.name.length);
const PICKED = byLength(COMMANDS.flatMap((command) => namesOf(command).map((name) => ({ command, name })))).map(({ command, name }) => ({ command, at: new RegExp(`^\\s*/?\\s*${escaped(name.normalize('NFC'))}\\s*:\\s*(.*)$`, 'isu') }));
const SLASHED = byLength(COMMANDS.flatMap((command) => wordsOf(command).map((name) => ({ command, name })))).map(({ command, name }) => ({ command, at: new RegExp(`^\\s*/\\s*${escaped(name.normalize('NFC'))}(?:\\s*:\\s*|\\s+)(\\S.*)$`, 'isu') }));

export const nameOf = (command, lang) => command[lang] || command.en;
export const hintOf = (command, lang) => (command.hint ? HINTS[command.hint][lang] || HINTS[command.hint].en : null);
// What the box holds after a command is picked.
export const startOf = (command, lang) => `${nameOf(command, lang)}: `;
export const needsMore = (command) => command.say.includes('{}');

// Everybody who works in the shop may tell us something; the platform login is ourselves.
export const maySend = ({ roles }) => roles.length > 0 && !roles.includes('platform');

export function mayCommand(command, who) {
  const [what, kind, topic] = command.does.split(':');
  const role = (list) => who.roles.some((r) => list.includes(r));
  if (what === 'feedback') return maySend(who);
  if (what === 'change') return role(CHANGERS) && Boolean(mayChange({ kind }, who));
  return role(what === 'list' ? CHANGERS : STAFF) && (what === 'list' || Boolean(mayLook({ kind, topic }, who)));
}

// null: an ordinary question. { query }: "/" and the first letters. { command, rest }: a command, and what stands behind it.
export function readCommand(text, who) {
  const typed = String(text ?? '').normalize('NFC');
  const slash = /^\s*\//.test(typed);
  const query = slash ? plain(typed.replace(/^\s*\/\s*/, '')).trimEnd() : null;
  // "/order rad" is still on the way to "order rad karo", and not "find order: rad".
  if (slash && COMMANDS.some((c) => wordsOf(c).some((name) => plain(name).startsWith(query)) && mayCommand(c, who))) return { query };
  for (const { command, at } of slash ? [...PICKED, ...SLASHED] : PICKED) {
    const rest = typed.match(at)?.[1];
    if (rest !== undefined && mayCommand(command, who)) return { command, rest: rest.trim() };
  }
  return slash ? { query } : null;
}

// The commands for "/can" (also a word inside the name) and, without "/", for the first letters of a name.
const MOST = 4;
export function commandsFor(text, who) {
  const read = readCommand(text, who);
  if (read?.command) return [];
  const letters = plain(text);
  if (!read && letters.trimEnd().length < 2) return [];
  const starts = (name, query) => plain(name).startsWith(query);
  const rank = (command) => {
    if (!read) return wordsOf(command).some((name) => starts(name, letters)) ? 0 : -1;
    if (wordsOf(command).some((name) => starts(name, read.query))) return 0;
    return wordsOf(command).some((name) => plain(name).split(' ').some((word) => word.startsWith(read.query))) ? 1 : -1;
  };
  const found = COMMANDS.map((command) => ({ command, rank: rank(command) })).filter((c) => c.rank >= 0 && mayCommand(c.command, who));
  return [0, 1].flatMap((n) => found.filter((c) => c.rank === n)).map((c) => c.command).slice(0, read ? COMMANDS.length : MOST);
}

// What the command opens: { look } or { change }, as the list of the Help box takes it. Null when something is still missing.
export function askOf({ command, rest }, who) {
  if (needsMore(command) && !rest) return null;
  const said = command.say.replace('{}', () => rest);
  const [what, kind] = command.does.split(':');
  if (what === 'feedback') return maySend(who) ? { change: { feedback: { kind, text: rest } } } : null;
  if (what === 'list') return asksForList(said) ? { change: { list: true } } : null;
  if (what === 'change') {
    const ask = readChange(said);
    const mine = ask?.kind === kind && mayChange(ask, who);
    return mine ? { change: { ask: mine } } : null;
  }
  const ask = readLook(said);
  return ask && mayLook(ask, who) ? { look: ask } : null;
}
