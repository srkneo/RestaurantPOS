// GROCUI7 (24 Dec 2026): the sizes the cashier gave the parts of the till, in pixels, kept on this computer only.
const KEY = 'pos.till.layout';
export const TILL_LIMITS = { side: { min: 288, max: 720, usual: 352 }, last: { min: 96, max: 560, usual: 232 } };
// What always stays for the other part: the list of items, and the amount with Take payment.
const KEEP = { side: 480, last: 210 };

export function clampSize(kind, size, area) {
  const { min, max } = TILL_LIMITS[kind];
  const room = kind === 'side' ? area.totalWidth : area.totalHeight;
  return Math.round(Math.max(min, Math.min(size, max, Math.max(min, room - KEEP[kind]))));
}

export function readLayout() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY)) ?? {};
    const size = (kind) => (Number.isFinite(saved[kind]) ? Math.min(TILL_LIMITS[kind].max, Math.max(TILL_LIMITS[kind].min, saved[kind])) : null);
    return { side: size('side'), last: size('last') };
  } catch {
    return { side: null, last: null };
  }
}

export function saveLayout(layout) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // A full or blocked storage: the sizes hold until the page is closed.
  }
}
