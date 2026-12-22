// KEY3 (22 Dec 2026): the pages in the main menu right now, group by group. Each NavGroup writes its own entries here, so "Go to"
// (Ctrl+K) always offers exactly the pages this person sees in the menu, also of features added later.
const groups = new Map();
const listeners = new Set();
let version = 0;

const changed = () => {
  version += 1;
  listeners.forEach((tell) => tell());
};
const sameGroup = (a, b) => a?.label === b.label && a.items.length === b.items.length && a.items.every((x, n) => x.to === b.items[n].to && x.label === b.items[n].label);

export function setNavGroup(id, group) {
  if (sameGroup(groups.get(id), group)) return;
  groups.set(id, group);
  changed();
}
export function removeNavGroup(id) {
  if (groups.delete(id)) changed();
}
// For useSyncExternalStore: "Go to" opened before the menu has loaded gets the pages when they come.
export const navVersion = () => version;
export function onNavChange(tell) {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

// Links that stand alone in the menu (POS, Platform) are read from the page itself.
function loneLinks(doc) {
  return [...doc.querySelectorAll('.pos-nav > a[href]')].map((a) => ({ to: a.getAttribute('href'), label: a.textContent.trim(), group: '' }));
}

// Every page once: { to, label, group }.
export function navPages(doc = document) {
  const seen = new Set();
  return [...groups.values()].flatMap((g) => g.items.map((i) => ({ to: i.to, label: i.label, group: g.items.length > 1 ? g.label : '' })))
    .concat(loneLinks(doc))
    .filter((p) => p.label && !seen.has(p.to) && seen.add(p.to));
}

// All typed words must be in the name or its group; names that start with the text come first.
export function findPages(pages, text) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return pages;
  const hits = pages.filter((p) => words.every((w) => `${p.label} ${p.group}`.toLowerCase().includes(w)));
  const starts = (p) => p.label.toLowerCase().startsWith(words[0]);
  return [...hits.filter(starts), ...hits.filter((p) => !starts(p))];
}
