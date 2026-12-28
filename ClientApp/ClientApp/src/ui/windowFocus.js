// FOCUS1 (27 Dec 2026): a window that opens has the cursor in its first box, so the cashier can type, tick or press Enter at once,
// without Tab. GlobalKeys starts the watcher once; it looks after every window (role dialog), also one whose content loads later.
// A window that looks after its own cursor (autoFocus, a ref) is left alone.
//   data-first on a control                this one gets the cursor, not the first one (Cash received in the bill window)
//   data-window-focus="fields" on a window only a box gets the cursor, never a button (FormDialog: Enter presses its main button)
//   data-window-focus="window"             the window itself (lists to read, the camera)
const WINDOW = '[role="dialog"][aria-modal="true"]';
const FIELD = 'input:not([type="hidden"]):not([type="file"]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled]):not([readonly])';
const NOT_TYPED = ['checkbox', 'radio', 'range', 'color', 'button', 'submit'];

// Cancel, Close and the X end the window and red buttons take something away: the cursor never starts there.
const isWayOut = (b) => b.closest('.pos-dialog-header, [data-key-tips]') !== null || b.matches('.btn-danger, .btn-outline-danger')
  || (b.closest('.pos-dialog-actions') !== null && b.matches('.btn-outline-secondary'));

// A phone or tablet without a mouse: a box with the cursor would open the keyboard over half of the window.
const fingersOnly = () => globalThis.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches === true;
const isTyped = (el) => !el.matches('select, button, a') && !NOT_TYPED.includes(el.type);

export function firstField(box) {
  const field = box.querySelector(FIELD);
  // Of a group of round buttons the chosen one: the arrow keys go on from there.
  if (field?.type !== 'radio' || field.checked) return field;
  return [...box.querySelectorAll('input[type="radio"]:not([disabled])')].find((r) => r.checked && r.name === field.name) ?? field;
}

export function firstControl(box) {
  const own = box.querySelector('[data-first]:not([disabled])');
  if (own) return own;
  const field = firstField(box);
  if (field || box.dataset.windowFocus === 'fields') return field;
  return [...box.querySelectorAll('button:not([disabled]), a[href]')].find((b) => !isWayOut(b)) ?? null;
}

// The Enter that opened the window may still be held down: it must not press anything in the new window.
function ignoreHeldEnter(doc) {
  const stop = () => {
    doc.removeEventListener('keydown', onDown, true);
    doc.removeEventListener('keyup', stop, true);
  };
  const onDown = (e) => {
    if (!e.repeat) { stop(); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
  };
  doc.addEventListener('keydown', onDown, true);
  doc.addEventListener('keyup', stop, true);
}

function focusWindow(box) {
  if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
  box.focus({ preventScroll: true });
}

// Puts the cursor in the window. False: nothing to go to yet (still loading), try again when the window changes.
export function focusFirst(box) {
  const doc = box.ownerDocument;
  const now = doc.activeElement;
  if (now && now !== box && box.contains(now)) return true;
  if (box.dataset.windowFocus === 'window') { focusWindow(box); return true; }
  const target = firstControl(box);
  if (!target) return false;
  ignoreHeldEnter(doc);
  if (isTyped(target) && fingersOnly()) { focusWindow(box); return true; }
  // The ring shows where the cursor is, also after a click with the mouse (the browser hides it then on buttons).
  target.dataset.startHere = '';
  target.addEventListener('blur', () => { delete target.dataset.startHere; }, { once: true });
  target.focus();
  return true;
}

// Watches the page for new windows. Returns the function that stops it.
export function watchWindows(doc = document) {
  const known = new WeakSet();
  let waiting = null;
  const look = () => {
    const windows = doc.querySelectorAll(WINDOW);
    const top = windows[windows.length - 1];
    if (top && !known.has(top)) {
      windows.forEach((w) => known.add(w));
      waiting = top;
    }
    if (!waiting) return;
    if (!waiting.isConnected || (waiting === top && focusFirst(waiting))) waiting = null;
  };
  // Somebody has already pressed something in the window: leave the cursor there.
  const touched = (e) => { if (waiting?.contains(e.target)) waiting = null; };
  const observer = new MutationObserver(look);
  observer.observe(doc.body, { childList: true, subtree: true });
  doc.addEventListener('pointerdown', touched, true);
  look();
  return () => {
    observer.disconnect();
    doc.removeEventListener('pointerdown', touched, true);
  };
}
