import { norm } from './helpSearch';

// HELPTYPE1 (owner, 29 Dec 2026): "if i write almost full question then only shows but half question says no answers". helpSearch.js looks at what a
// question means; here only the letters count: which of our questions goes on like the half one in the box? "how do i c" is "How do I cancel an order?"
const tokensOf = (text) => norm(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const STARTS = 3; // the question begins with it
const INSIDE = 2; // these words stand in it, one after the other
const ANYWHERE = 1; // all its words are there, in another order or among the words that people type

const kept = new WeakMap();
function linesOf(answers) {
  if (!kept.has(answers)) {
    const line = (text) => ` ${tokensOf(text).join(' ')}`;
    kept.set(answers, answers.map((a) => ({ answer: a, questions: Object.values(a.q).map(line), others: Object.values(a.words ?? {}).flatMap((w) => String(w).split(';')).map(line) })));
  }
  return kept.get(answers);
}

// The last word may still be half; a space after it says that it is whole.
function levelOf({ questions, others }, typed, words) {
  if (questions.some((q) => `${q} `.startsWith(typed))) return STARTS;
  if (questions.some((q) => `${q} `.includes(typed))) return INSIDE;
  const all = (q) => words.every((w) => `${q} `.includes(w));
  return questions.some(all) || others.some((o) => `${o} `.includes(typed)) ? ANYWHERE : 0;
}

// found: what the search knows already, best first. A question with these very words comes before one that only has the same subject.
export function withTyped(index, text, found, { may = () => true, bonus = () => 0, limit = 5 } = {}) {
  const tokens = tokensOf(text);
  if (tokens.length === 0) return found;
  const open = !/\s$/.test(text);
  const words = tokens.map((w, n) => ` ${w}${open && n === tokens.length - 1 ? '' : ' '}`);
  const typed = ` ${tokens.join(' ')}${open ? '' : ' '}`;
  const levels = new Map(linesOf(index.answers).map((line) => [line.answer, levelOf(line, typed, words)]).filter(([, level]) => level > 0));
  const near = (a) => tokens.length > 1 && (levels.get(a) ?? 0) >= INSIDE;
  const known = new Set(found);
  const more = [...levels].filter(([a]) => !known.has(a) && may(a)).map(([a, level]) => ({ a, rank: level + bonus(a) })).sort((x, y) => y.rank - x.rank).map((x) => x.a);
  const list = [...found.filter(near), ...more.filter(near), ...found.filter((a) => !near(a)), ...more.filter((a) => !near(a))];
  return list.slice(0, limit);
}
