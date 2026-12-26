import { isTyping } from '../components/posKeys';

// KEY3 (22 Dec 2026): keys that work on every page, so the whole app can be used without a mouse. The POS, the kitchen screen, the
// orders page and the grocery counter keep their own keys; a key one of them has used already is left alone.
const BUTTONS = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])';

export const PAGE_KEYS = [
  ['Alt', 'pageKeys.tips'],
  ['Ctrl+K', 'pageKeys.goto'], ['Alt+M', 'pageKeys.menu'], ['Alt+N', 'pageKeys.new'], ['/', 'pageKeys.search'], ['Ctrl+S', 'pageKeys.save'],
  ['Alt+H', 'helpBox.key'], ['↑ ↓', 'pageKeys.rows'], ['Tab, Shift+Tab', 'pageKeys.tab'], ['Enter, Space', 'pageKeys.press'], ['Esc', 'pageKeys.close'], ['F1, ?', 'pageKeys.help'],
];
export const COUNTER_LIST = [
  ['F2', 'retail.billing.pay'], ['F3', 'retail.till.quantity'], ['F4', 'retail.billing.hold'], ['F7', 'retail.till.discount'], ['F8', 'retail.billing.heldTitle'], ['F9', 'retail.till.reprint'], ['Shift+F9', 'retail.till.sendBill'],
  ['F10, F10', 'retail.billing.clear'], ['Delete', 'retail.till.remove'], ['↑ ↓', 'pageKeys.counterLine'], ['← →', 'pageKeys.counterQty'], ['Shift+C / Shift+U', 'pageKeys.counterPay'], ['Shift+1 – Shift+4', 'retail.till.cashGiven'], ['Esc', 'pageKeys.counterScan'],
];

// What a key press means, or null. windowOpen: a pop-up is open, then only Ctrl+S (its Save button) works.
export function pageKey(e, { windowOpen = false, ownHelp = false, ownRows = false } = {}) {
  if (e.defaultPrevented || e.isComposing) return null;
  const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
  const alt = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  const letter = /^Key([A-Z])$/.exec(e.code ?? '')?.[1] ?? String(e.key ?? '').toUpperCase();
  if (ctrl && letter === 'S') return ownHelp ? null : 'save';
  if (windowOpen) return null;
  if (ctrl && letter === 'K') return 'goto';
  if (alt && letter === 'M') return 'menu';
  // The POS and the kitchen screen: only Go to and the menu, the rest are their own keys.
  if (ownHelp) return null;
  if (alt && letter === 'N') return 'new';
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === 'F1' && !e.shiftKey) return 'help';
  if (isTyping(e.target)) return null;
  if (e.key === '?') return 'help';
  if (e.key === '/') return 'search';
  // The bill lines of the counter and the rows of the Orders page have arrow keys of their own.
  const row = ownRows ? null : e.target?.closest?.('main tbody tr');
  if (row && row !== e.target && row.dataset.orderId === undefined && !e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return e.key === 'ArrowDown' ? 'rowDown' : 'rowUp';
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target?.closest?.('.pos-nav')) return e.key === 'ArrowRight' ? 'navRight' : 'navLeft';
  return null;
}

const shown = (el) => el.offsetParent !== null || el.getClientRects?.().length > 0 || !el.ownerDocument.defaultView?.CSS;

function focusOn(el) {
  if (!el) return false;
  el.focus();
  el.scrollIntoView?.({ block: 'nearest' });
  return true;
}

// The same button one row up or down (Edit of the next product); a row without that many buttons gives its last one.
export function moveRow(target, step) {
  const row = target.closest('tbody tr');
  const at = [...row.querySelectorAll(BUTTONS)].indexOf(target);
  const rows = [...row.parentElement.children];
  for (let n = rows.indexOf(row) + step; n >= 0 && n < rows.length; n += step) {
    const buttons = [...rows[n].querySelectorAll(BUTTONS)];
    if (buttons.length > 0) return focusOn(buttons[Math.min(Math.max(at, 0), buttons.length - 1)]);
  }
  return false;
}

// Left and right between the headings of the main menu; it goes round.
export function moveNav(target, step) {
  const nav = target.closest('.pos-nav');
  const heads = [...nav.children].map((c) => (c.matches('a, button') ? c : c.querySelector('button'))).filter(Boolean);
  const at = heads.findIndex((h) => h === target || h.parentElement.contains(target) && h.parentElement !== nav);
  return focusOn(heads[(at + step + heads.length) % heads.length]);
}

export const SEARCH_BOX = 'main input[type="search"], main [role="search"] input, main input[role="combobox"]';

// Does an action on this page; false when the page has nothing for it (the key then does nothing).
export function runPageKey(action, doc, target) {
  const main = doc.querySelector('main');
  if (action === 'menu') return focusOn(doc.querySelector('.pos-nav > a, .pos-nav button'));
  if (action === 'navLeft' || action === 'navRight') return moveNav(target, action === 'navRight' ? 1 : -1);
  if (action === 'rowUp' || action === 'rowDown') return moveRow(target, action === 'rowDown' ? 1 : -1);
  if (action === 'search') return focusOn([...doc.querySelectorAll(SEARCH_BOX)].find(shown));
  if (action === 'new') {
    const add = main?.querySelector('.pos-page-head .btn-primary:not([disabled])');
    if (add) { add.click(); return true; }
    // A page with the form right on it (Expenses): its first box; else the cursor goes to the first main button.
    const box = [...(main?.querySelectorAll('form:not([role="search"]):not(.retail-scan) :is(input, select, textarea):not([disabled]):not([type="hidden"])') ?? [])].find(shown);
    return focusOn(box ?? main?.querySelector('.btn-primary:not([disabled])'));
  }
  if (action === 'save') {
    const windows = doc.querySelectorAll('[aria-modal="true"]');
    const box = windows[windows.length - 1];
    let form;
    if (box) form = box.matches('form') ? box : box.querySelector('form');
    else {
      form = target?.closest?.('main form') ?? null;
      const all = [...(main?.querySelectorAll('form:not([role="search"]):not(.retail-scan)') ?? [])];
      if (!form && all.length === 1) [form] = all;
      if (form?.matches('[role="search"], .retail-scan')) form = null;
    }
    const button = form && [...form.querySelectorAll('button')].find((b) => b.type === 'submit' && !b.disabled);
    button?.click();
    // The browser's own "save page" window never opens over the till.
    return true;
  }
  return false;
}
