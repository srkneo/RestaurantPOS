import { formatQty } from './RetailStockPage';

// P7-02b (Mahesh, 15 Dec 2026): helpers for the stock take screen.
const QTY = /^\d+(\.\d{1,3})?$/;

// A handheld scanner types the code and presses Enter. The quantity is optional: empty adds 1 piece or pack, and a
// loose item needs its kg or litre (the server says so). Errors are i18n keys.
export function scanBody(code, quantity) {
  const c = String(code ?? '').trim();
  if (c === '') return { error: 'retail.take.typeCode' };
  const q = String(quantity ?? '').trim();
  if (q === '') return { body: { code: c, quantity: null } };
  if (!QTY.test(q) || Number(q) <= 0 || Number(q) > 100000) return { error: 'retail.take.badQty' };
  return { body: { code: c, quantity: Number(q) } };
}

// +2, -0.500, 0: a difference with its sign.
export function signedQty(quantity, unit) {
  const n = Number(quantity ?? 0);
  return n > 0 ? `+${formatQty(n, unit)}` : formatQty(n, unit);
}

export function takeTitle(take, t) {
  return take.category
    ? t('retail.take.titleCategory', { number: take.number, category: take.category })
    : t('retail.take.title', { number: take.number });
}

// Lines with a difference first (biggest value first), then the rest by name, so the owner checks the misses.
export function sortLines(lines) {
  return [...lines].sort((a, b) => {
    const da = Math.abs(Number(a.value ?? a.difference ?? 0));
    const db = Math.abs(Number(b.value ?? b.difference ?? 0));
    if (db !== da) return db - da;
    return a.name.localeCompare(b.name);
  });
}
