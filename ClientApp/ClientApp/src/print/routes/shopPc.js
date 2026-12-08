import { getPrinter } from '../printerSetting';

// PRN4: on the shop PC edition, phones and tablets send the print to the POS server, which passes it to the printer on the
// shop network or on the PC's USB port. The server says whether such a printer is set up (GET /api/print/shop-printer).
let state = { available: false, checkedAt: 0, pending: null };
const listeners = new Set();

// Tests only.
export function resetShopPc() {
  state = { available: false, checkedAt: 0, pending: null };
  listeners.clear();
}

export function onShopPcChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function refreshShopPc() {
  if (state.pending) return state.pending;
  state.pending = (async () => {
    let available = false;
    try {
      const res = await fetch('/api/print/shop-printer');
      const data = res.ok ? await res.json() : null;
      available = !!data?.available;
    } catch {
      available = false;
    }
    const changed = available !== state.available;
    state = { available, checkedAt: Date.now(), pending: null };
    if (changed) listeners.forEach((fn) => { try { fn(available); } catch { /* listener gone */ } });
    return available;
  })();
  return state.pending;
}

// Synchronous for the route list: the last answer (the printer card asks the server when it opens). Before the first
// answer a device that already chose this route keeps it, so the first print after a reload still goes to the shop PC;
// if the shop PC has no printer any more, the print fails with "Use print window".
export function isShopPcAvailable() {
  if (state.checkedAt === 0) return getPrinter().route === 'shop-pc';
  return state.available;
}

export function toBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray ? bytes.subarray(i, i + step) : bytes.slice(i, i + step)));
  }
  return btoa(binary);
}

const NO_USB = 'USB printer not found on the shop PC.';

export async function sendShopPc(bytes, ctx = {}) {
  const res = await fetch('/api/print/raw', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: ctx.kind ?? 'test', refId: ctx.id ?? null, data: toBase64(bytes) }),
  });
  if (res.ok) return;
  const body = await res.json().catch(() => ({}));
  const err = new Error(body?.message || 'Shop PC print failed');
  err.status = res.status;
  if (res.status === 409 || res.status === 404) err.code = 'shopNoPrinter';
  else if (res.status === 502) err.code = body?.message === NO_USB ? 'shopNoUsb' : 'shopNoAnswer';
  throw err;
}

export const shopPcRoute = {
  labelKey: 'printer.route.shopPc',
  label: 'Printer on the shop PC',
  wants: 'bytes',
  available: isShopPcAvailable,
  send: sendShopPc,
};
