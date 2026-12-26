// HELP1c: answers that the platform owner added without a new version. They come from one public address, only what is switched on;
// the browser asks with the ETag, and the last list stays on this device for the time without internet.
const ADDRESS = '/api/public/guide/help-answers';
const KEPT = 'pos-help-added';

const texts = (value) => (typeof value === 'string' && value.trim() ? value : null);
const list = (value) => (Array.isArray(value) && value.length >= 2 ? value.map((line) => String(line).replaceAll('->', '→')) : null);

// The answer as the panel and the search use it. Without a Gujarati or Hindi text the English one is shown.
export function toAnswer({ id, q, words, steps } = {}) {
  const en = texts(q?.en);
  const english = list(steps?.en);
  if (!texts(id) || !en || !english) return null;
  return {
    id, added: true, q: { en, gu: texts(q.gu) ?? en, hi: texts(q.hi) ?? en }, words: { en: texts(words) ?? '' },
    lines: { en: english, gu: list(steps.gu) ?? english, hi: list(steps.hi) ?? english },
  };
}

export function keptAnswers() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? '[]');
    return Array.isArray(kept) ? kept.map(toAnswer).filter(Boolean) : [];
  } catch {
    return [];
  }
}

// true = the list on this device changed.
export async function fetchAnswers() {
  try {
    const res = await fetch(ADDRESS);
    const body = res.ok ? await res.json() : null;
    if (!Array.isArray(body?.answers)) return false;
    const now = JSON.stringify(body.answers);
    if (now === (localStorage.getItem(KEPT) ?? '[]')) return false;
    localStorage.setItem(KEPT, now);
    return true;
  } catch {
    return false; // no internet, or no room to keep it: the answers from before stay
  }
}

// An added answer with the id of a tested one takes its place, but stays with its page, role and feature.
export function withAdded(tested, added) {
  const own = new Map(added.map((a) => [a.id, a]));
  const known = new Set(tested.map((a) => a.id));
  return [...tested.map((a) => (own.has(a.id) ? { ...a, ...own.get(a.id) } : a)), ...added.filter((a) => !known.has(a.id))];
}
