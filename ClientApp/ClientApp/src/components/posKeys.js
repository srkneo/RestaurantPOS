// KEY1a (Mahesh, 11 Dec 2026): keyboard shortcuts of the POS screen, spec tasks/specs/KEY1-keyboard-shortcuts.md.
// posKeyAction turns a keydown into the name of a POS action; POSMenu runs it exactly as the button does
// (same checks, same roles). Browser keys (Ctrl+N/T/W/R/L/P, F5, F11, F12, Alt+letters) are never used.

const F_KEYS = new Map([
  ['F1', 'help'], ['F2', 'code'], ['F3', 'search'], ['F4', 'type'], ['F6', 'table'], ['F7', 'hold'], ['F8', 'place'], ['F9', 'placeBill'], ['F10', 'bill'],
]);
const CTRL_KEYS = new Map([['f', 'search'], ['b', 'bill'], ['arrowup', 'linePrev'], ['arrowdown', 'lineNext']]);
const PLAIN_KEYS = new Map([
  ['/', 'code'], ['?', 'help'], ['+', 'qtyUp'], ['-', 'qtyDown'], ['Delete', 'lineRemove'], ['n', 'lineNote'], ['N', 'lineNote'],
]);
const TILE_KEYS = new Map([
  ['ArrowLeft', 'tile:ArrowLeft'], ['ArrowRight', 'tile:ArrowRight'], ['ArrowUp', 'tile:ArrowUp'], ['ArrowDown', 'tile:ArrowDown'], ['Escape', 'tileExit'],
]);
const BOXES_INTO_TILES = new Set(['pos-search', 'pos-code']);
const NOT_TEXT = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image']);
const HINTS_KEY = 'pos-shortcut-hints';

// A text box: there single letters, +, -, / and Delete are typing, not shortcuts.
export function isTyping(target) {
  const tag = target?.tagName?.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') return !NOT_TEXT.has((target.getAttribute('type') || 'text').toLowerCase());
  return target?.isContentEditable === true;
}

const isTile = (target) => target?.classList?.contains('pos-item') === true;

function altDigit(e) {
  const fromCode = /^(?:Digit|Numpad)(\d)$/.exec(e.code ?? '');
  if (fromCode) return fromCode[1];
  return /^\d$/.test(e.key ?? '') ? e.key : null;
}

// F-keys and Ctrl keys work everywhere on the page; single keys only outside text boxes.
export function posKeyAction(e) {
  const key = e.key ?? '';
  const ctrl = e.ctrlKey === true || e.metaKey === true;
  if (e.altKey) {
    const digit = (ctrl || e.shiftKey) ? null : altDigit(e);
    return digit === null ? null : `category:${digit}`;
  }
  // BILL2 (Mahesh, 13 Dec 2026): Shift+F9 = Bill only: place the order and print the bill, with no KOT print.
  if (key === 'F9' && e.shiftKey && !ctrl) return 'billOnly';
  if (F_KEYS.has(key)) return (ctrl || e.shiftKey) ? null : F_KEYS.get(key);
  if (ctrl) {
    if (key === 'Enter') return e.shiftKey ? 'placeBill' : 'place';
    return e.shiftKey ? null : (CTRL_KEYS.get(key.toLowerCase()) ?? null);
  }
  const target = e.target;
  // FOCUS1: after a search Tab or Enter goes straight to the first dish found, not through all categories; Shift+Tab goes back.
  if (target?.id === 'pos-search' && target.value?.trim() && !e.shiftKey && !e.isComposing && (key === 'Tab' || key === 'Enter')) return 'tiles';
  if (isTile(target) && key === 'Tab' && e.shiftKey) return 'found';
  if (isTile(target) && TILE_KEYS.has(key)) return TILE_KEYS.get(key);
  if (key === 'ArrowDown' && BOXES_INTO_TILES.has(target?.id)) return 'tiles';
  if (isTyping(target)) return null;
  return PLAIN_KEYS.get(key) ?? null;
}

// Arrow keys on the dish tiles (a grid of `columns` per row). Up from the top row answers -1: back to the code box.
export function nextTileIndex(index, direction, count, columns) {
  if (index < 0) return 0;
  const cols = Math.max(1, columns || 1);
  const steps = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols };
  const next = index + (steps[direction] ?? 0);
  if (direction === 'ArrowUp' && next < 0) return -1;
  return next < 0 || next >= count ? index : next;
}

// Ctrl+Up / Ctrl+Down over the order lines; with no line picked yet Down picks the first and Up the last.
export function nextLineIndex(index, step, count) {
  if (index < 0) return step > 0 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, index + step));
}

// The rows of the F1 help window: only keys this person can use on this screen.
export function posShortcutList({ hasCodes, canTable, canType, canBill }) {
  return [
    hasCodes && ['F2 / /', 'keys.code'],
    ['F3 / Ctrl+F', 'keys.search'],
    ['↓ ← → ↑ Enter Esc', 'keys.tiles'],
    ['Alt+1 … Alt+9', 'keys.categories'],
    canType && ['F4', 'keys.type'],
    canTable && ['F6', 'keys.table'],
    ['Ctrl+↑ / Ctrl+↓', 'keys.lines'],
    ['+ / -', 'keys.qty'],
    ['Delete', 'keys.remove'],
    ['N', 'keys.note'],
    ['F7', 'keys.hold'],
    ['F8 / Ctrl+Enter', 'keys.place'],
    canBill && ['F9 / Ctrl+Shift+Enter', 'keys.placeBill'],
    canBill && ['Shift+F9', 'keys.billOnly'],
    canBill && ['F10 / Ctrl+B', 'keys.bill'],
    ['F1 / ?', 'keys.help'],
    ['Alt+H', 'helpBox.key'],
  ].filter(Boolean);
}

// Show shortcut hints: a choice per device; on by default on a PC (mouse), off on phones and tablets (touch).
export function hintsOn() {
  try {
    const saved = window.localStorage.getItem(HINTS_KEY);
    if (saved === 'on' || saved === 'off') return saved === 'on';
  } catch {
    // storage blocked (private window): the device default below
  }
  return typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches === true;
}

export function setHintsOn(on) {
  try {
    window.localStorage.setItem(HINTS_KEY, on ? 'on' : 'off');
  } catch {
    // storage blocked: the choice lasts until the page is closed
  }
}
