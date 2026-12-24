// KEY5 (24 Dec 2026): every button has a key. Alt shows a letter on each button, link and box that is on the screen (or in the open
// window); typing it presses the button. This file finds the buttons and gives them their letters.
const WHAT = 'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [role="option"]';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MORE = '0987654321';

// items: [{ label, row }] in the order of the page; row is 1, 2, 3 ... for a button in a list and null outside. Outside a list a button
// gets one letter, if possible the first one of its name; in a list the number of the row comes first (2E: Edit of the second row).
export function giveCodes(items) {
  const taken = new Set();
  const letterFor = (label, before) => [...String(label ?? '').toUpperCase().replace(/[^A-Z]/g, ''), ...LETTERS].find((c) => !taken.has(before + c));
  const take = (code) => { taken.add(code); return code; };
  // Lists first: their numbers must be free.
  const codes = items.map(({ label, row }) => {
    if (row === null || row > 9) return null;
    const letter = letterFor(label, String(row));
    return letter ? take(row + letter) : null;
  });
  return items.map(({ label, row }, at) => {
    if (codes[at]) return codes[at];
    if (row === null) {
      const letter = letterFor(label, '');
      if (letter) return take(letter);
    }
    // More buttons than letters: a number in front.
    for (const first of MORE) {
      const letter = letterFor(label, first);
      if (letter) return take(first + letter);
    }
    return null;
  });
}

function nameOf(el) {
  const own = el.getAttribute('aria-label') || el.innerText || el.textContent || el.getAttribute('title');
  return (own || el.labels?.[0]?.textContent || el.getAttribute('placeholder') || '').trim();
}

// The part of the element that can be seen, or null: not scrolled away and not under something else.
function placeOf(el, view) {
  const box = el.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return null;
  const x = Math.max(box.left, 0);
  const y = Math.max(box.top, 0);
  const right = Math.min(box.right, view.innerWidth);
  const bottom = Math.min(box.bottom, view.innerHeight);
  if (right - x < 8 || bottom - y < 8 || view.getComputedStyle(el).visibility === 'hidden') return null;
  const doc = el.ownerDocument;
  if (typeof doc.elementFromPoint === 'function') {
    const top = doc.elementFromPoint((x + right) / 2, (y + bottom) / 2);
    if (!top || !(el.contains(top) || top.contains(el) || [...(el.labels ?? [])].some((l) => l.contains(top)))) return null;
  }
  return { x, y };
}

// The open window, or the page.
function rootOf(doc) {
  const windows = doc.querySelectorAll('[aria-modal="true"]');
  return windows[windows.length - 1] ?? doc.body;
}

// The arrow and page keys move a long page or window while the letters are shown, for the buttons further down.
export const SCROLL = { ArrowDown: 0.5, PageDown: 0.85, ArrowUp: -0.5, PageUp: -0.85 };
export function scrollTips(key, doc = document) {
  const root = rootOf(doc);
  const long = (el) => el && el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(doc.defaultView.getComputedStyle(el).overflowY);
  const box = [root, root.parentElement].find(long) ?? [...root.querySelectorAll('form, main, section, div')].find(long);
  const page = root === doc.body && doc.scrollingElement?.scrollHeight > doc.scrollingElement?.clientHeight + 4 ? doc.scrollingElement : null;
  const target = page ?? box;
  target?.scrollBy?.({ top: target.clientHeight * SCROLL[key], behavior: 'instant' });
}

// Everything that can be pressed now: [{ el, code, x, y }].
export function findTips(doc = document) {
  const view = doc.defaultView;
  const root = rootOf(doc);
  const found = [...root.querySelectorAll(WHAT)].filter((el) => !el.closest('[aria-hidden="true"], [data-key-tips]'))
    .map((el) => ({ el, place: placeOf(el, view) })).filter((f) => f.place);
  const rows = [];
  const rowOf = (el) => {
    const row = el.closest('tbody tr');
    if (!row) return null;
    if (!rows.includes(row)) rows.push(row);
    return rows.indexOf(row) + 1;
  };
  // The page comes before the menu on top, so its buttons get the first letter of their name.
  const list = [...found.filter((f) => !f.el.closest('.pos-header')), ...found.filter((f) => f.el.closest('.pos-header'))];
  const codes = giveCodes(list.map((f) => ({ label: nameOf(f.el), row: rowOf(f.el) })));
  return list.map((f, at) => ({ el: f.el, code: codes[at], ...f.place })).filter((tip) => tip.code);
}

const TICKS = ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image', 'color'];

// Presses a button; a box gets the cursor.
export function pressTip(el) {
  el.focus?.();
  if (el.matches('select')) {
    try { el.showPicker?.(); } catch { /* the arrow keys choose */ }
    return;
  }
  if (el.matches('textarea') || (el.matches('input') && !TICKS.includes(el.type))) {
    el.select?.();
    return;
  }
  el.click();
}
