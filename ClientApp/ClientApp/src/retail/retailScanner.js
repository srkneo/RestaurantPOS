// GROCUI3 (22 Dec 2026): a barcode scanner types like a very fast keyboard and ends with Enter. When the cursor is not in
// the scan box, the code would land in a quantity, a name or the cash box, and the Enter would press a button. These tell a
// scan from typing by its speed, put the box back as it was, and hand the code to the counter.
export const SCAN_MIN = 8; // the shortest maker's barcode (EAN-8)
export const SCAN_GAP = 80; // ms: a longer pause between two keys starts again
export const SCAN_AVERAGE = 40; // ms per key: people type slower than this

// Follows the keys. press(key, time, target) gives { code, target, value } on the Enter that ends a scan, otherwise null;
// value is what the box held before the scan.
export function scanReader() {
  let burst = null;
  const press = (key, time, target) => {
    if (key === 'Shift') return null;
    const last = burst;
    burst = null;
    const inTime = last !== null && last.target === target && time - last.last <= SCAN_GAP;
    if (key === 'Enter') {
      if (!inTime || last.text.length < SCAN_MIN || !/^[A-Za-z0-9-]*\d{6}[A-Za-z0-9-]*$/.test(last.text)) return null;
      if ((last.last - last.start) / (last.text.length - 1) > SCAN_AVERAGE) return null;
      return { code: last.text, target, value: last.value };
    }
    if (typeof key !== 'string' || key.length !== 1) return null;
    burst = inTime ? { ...last, text: last.text + key, last: time } : { text: key, start: time, last: time, target, value: target?.value };
    return null;
  };
  return { press, reset: () => { burst = null; } };
}

// Puts a box back to what it held, so that React sees the change like typing.
export function putBack(box, value) {
  const proto = { INPUT: 'HTMLInputElement', TEXTAREA: 'HTMLTextAreaElement', SELECT: 'HTMLSelectElement' }[box?.tagName];
  if (!proto || typeof value !== 'string' || box.value === value) return;
  Object.getOwnPropertyDescriptor(window[proto].prototype, 'value').set.call(box, value);
  box.dispatchEvent(new Event(box.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}

// Listens on the whole page. skip(target): the scan box itself, which reads its own scans. Returns the function that stops it.
export function watchScanner(page, { skip, onScan }) {
  const reader = scanReader();
  const onKey = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || skip(e.target)) {
      reader.reset();
      return;
    }
    const scan = reader.press(e.key, e.timeStamp, e.target);
    if (!scan) return;
    e.preventDefault();
    e.stopPropagation();
    putBack(scan.target, scan.value);
    onScan(scan.code);
  };
  page.addEventListener('keydown', onKey, true);
  return () => page.removeEventListener('keydown', onKey, true);
}
