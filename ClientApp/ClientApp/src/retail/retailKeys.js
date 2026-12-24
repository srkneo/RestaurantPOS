// GROCUI2 (22 Dec 2026): the keys of the grocery counter, so a whole bill can be made without the mouse.
// F6 and F12 are left alone (the browser uses them); F1, F5 and F11 are help, reload and full screen.
export const COUNTER_KEYS = {
  F2: 'pay', F3: 'quantity', F4: 'hold', F7: 'discount', F8: 'held', F9: 'reprint', F10: 'clear', Delete: 'remove', ArrowUp: 'up', ArrowDown: 'down', Escape: 'scan',
  // KEY4 (23 Dec 2026): one more or one less of the marked line.
  ArrowRight: 'more', ArrowLeft: 'less',
};
// The + and - of the number pad do the same. By their place on the keyboard: a barcode can hold a normal + or -.
const PAD_KEYS = { NumpadAdd: 'more', NumpadSubtract: 'less' };
const HELD_DOWN = new Set(['up', 'down', 'more', 'less']);
const NEEDS_LINES = new Set(['pay', 'quantity', 'hold', 'clear', 'remove', ...HELD_DOWN]);

// The counter action for a key press, or null. Nothing happens while a window is open, while the counter is busy, with Ctrl,
// Alt or Cmd held, or for a key held down. Delete and the arrows stay normal typing keys inside a box: they act on the bill
// only from the scan box (Delete: an empty one) or when no box has the cursor.
export function counterKey(event, { windowOpen = false, busy = false, hasLines = false, hasDiscounts = false, hasReceipt = false, inScan = false, scanEmpty = true } = {}) {
  if (!event || event.ctrlKey || event.altKey || event.metaKey) return null;
  // GROCUI7 (24 Dec 2026): Shift+F9 goes to the customer's mobile number of the paid bill; Esc from the empty scan box closes it.
  let action = event.shiftKey && event.key === 'F9' ? 'send' : COUNTER_KEYS[event.key] ?? PAD_KEYS[event.code];
  if (action === 'scan' && hasReceipt && !hasLines && inScan && scanEmpty) action = 'next';
  if (!action || windowOpen || busy) return null;
  if (event.repeat && !HELD_DOWN.has(action)) return null;
  if (NEEDS_LINES.has(action) && !hasLines) return null;
  if (action === 'discount' && !hasDiscounts) return null;
  if ((action === 'reprint' || action === 'send') && !hasReceipt) return null;
  const typing = !inScan && ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target?.tagName);
  if (typing && (action === 'remove' || HELD_DOWN.has(action))) return null;
  if (['remove', 'more', 'less'].includes(action) && inScan && !scanEmpty) return null;
  return action;
}

// The line the keys work on after an arrow key: one row up or down, staying on the first or last row.
export function moveLine(lines, currentId, step) {
  const at = Math.max(0, lines.findIndex((l) => l.productId === currentId));
  return lines[Math.min(lines.length - 1, Math.max(0, at + step))]?.productId ?? null;
}
