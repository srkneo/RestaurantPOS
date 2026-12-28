// KEY1b (Mahesh, 11 Dec 2026): keys of the bill window, the Orders page and the Alt+ page keys, spec
// tasks/specs/KEY1-keyboard-shortcuts.md. Each function only names the action; the screen runs it exactly as its button
// does (same checks, same roles). Browser keys (Ctrl+N/T/W/R/L/P, F5, F11, F12, Alt+F/E) are never used.
import { isTyping } from './posKeys';

const BILL_LETTERS = new Map([['c', 'cash'], ['u', 'upi'], ['p', 'print'], ['w', 'whatsapp'], ['d', 'discount']]);
// Boxes of the bill window where Enter presses that part's main button (Record payment, Make bill, Void, Approve, Send).
const BILL_ENTER_BOXES = new Set([
  'bill-amount', 'bill-tendered', 'bill-discount', 'bill-discount-reason', 'bill-discount-pin', 'bill-packing', 'bill-delivery', 'bill-void-reason', 'bill-void-pin', 'bill-reprint-pin', 'wa-phone-input',
]);
// These keep their own Enter (a button clicks itself, a text area takes a new line).
const OWN_ENTER = new Set(['button', 'a', 'select', 'textarea', 'summary']);

// Bill window: C Cash, U UPI, a digit starts Cash received, Enter = the main button, P Print, W WhatsApp, D discount,
// Esc closes. Letters and digits typed in a box are text. FOCUS1: Cash received has the cursor from the start and takes only a
// number, so the letters keep working there; Enter in an empty coupon box makes the bill, with a code it checks the code.
export function billKeyAction(e) {
  const key = e.key ?? '';
  if (key === 'Escape') return 'close';
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  const target = e.target;
  if (key === 'Enter') {
    if (target?.id === 'bill-coupon') return target.value.trim() ? null : 'main';
    if (BILL_ENTER_BOXES.has(target?.id)) return 'main';
    const tag = target?.tagName?.toLowerCase();
    return isTyping(target) || OWN_ENTER.has(tag) ? null : 'main';
  }
  if (isTyping(target) && (target.id !== 'bill-tendered' || /^\d$/.test(key))) return null;
  if (/^\d$/.test(key)) return `digit:${key}`;
  // BILL2 (Mahesh, 13 Dec 2026): Shift+C / Shift+U record the whole amount due as paid in cash / by UPI in one key.
  if (e.shiftKey && key.toLowerCase() === 'c') return 'cashExact';
  if (e.shiftKey && key.toLowerCase() === 'u') return 'upiExact';
  return BILL_LETTERS.get(key.toLowerCase()) ?? null;
}

// Orders page: Down from the search box or the page picks the first order, Up/Down move between orders,
// Enter or B opens the order's bill, H = Food delivered / Handed over (the green button of the row).
export function orderKeyAction(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  const key = e.key ?? '';
  const target = e.target;
  const onRow = target?.matches?.('tr[data-order-id]') === true;
  if (key === 'ArrowDown' && target?.id === 'orders-search') return 'next';
  if (isTyping(target)) return null;
  const onPage = !target || target === document.body || target === document.documentElement;
  if (key === 'ArrowDown') return onRow || onPage ? 'next' : null;
  if (key === 'ArrowUp') return onRow ? 'prev' : null;
  if (key === 'Enter') return onRow ? 'bill' : null;
  const inRow = target?.closest?.('tr[data-order-id]') != null;
  const letter = key.toLowerCase();
  if (letter === 'b' && inRow) return 'bill';
  if (letter === 'h' && inRow) return 'done';
  return null;
}

// Alt+P POS, Alt+O Orders, Alt+K Kitchen screen, Alt+R Reports: the same roles and features as the menu and the routes.
const NAV_KEYS = [
  { code: 'KeyP', to: '/pos', roles: ['cashier', 'manager', 'admin', 'waiter'] },
  { code: 'KeyO', to: '/orders', roles: ['cashier', 'manager', 'admin'] },
  { code: 'KeyK', to: '/kitchen', roles: ['kitchen', 'manager', 'admin'], capability: 'kitchen-screen' },
  { code: 'KeyR', to: '/admin/reports', roles: ['manager', 'admin'] },
];

// GROCUI1: in a grocery-only store Alt+P opens the grocery counter (cashier, manager, owner), not the restaurant POS.
const COUNTER_ROLES = ['cashier', 'manager', 'admin'];

export function navKeyTarget(e, roles, has, groceryOnly = false) {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const letter = /^Key([A-Z])$/.exec(e.code ?? '')?.[1] ?? String(e.key ?? '').toUpperCase();
  const entry = NAV_KEYS.find((n) => n.code === `Key${letter}`);
  if (!entry) return null;
  if (!entry.roles.some((r) => (roles ?? []).includes(r))) return null;
  if (entry.capability && !has(entry.capability)) return null;
  if (groceryOnly && entry.to === '/pos') return COUNTER_ROLES.some((r) => roles.includes(r)) ? '/retail/billing' : null;
  // GROCUI6: Alt+R opens the grocery reports; Alt+O has no page in a grocery-only store.
  if (groceryOnly && entry.to === '/admin/reports') return '/retail/reports';
  if (groceryOnly && entry.to === '/orders') return null;
  return entry.to;
}
