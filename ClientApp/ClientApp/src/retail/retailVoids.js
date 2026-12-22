import { lineTotal } from './retailBill';

// P6-02b (Mahesh, 15 Dec 2026): what the counter sends when an item is taken off a bill or the bill is cleared, and how
// the owner's report names each removal. The server checks the manager PIN and writes the removal down.

export const PIN_PATTERN = /^\d{4,6}$/;

// The PIN typed, trimmed, or null when it is not 4 to 6 digits.
export function pinOf(text) {
  const pin = String(text ?? '').trim();
  return PIN_PATTERN.test(pin) ? pin : null;
}

const extra = (pin, reason) => {
  const why = String(reason ?? '').trim();
  return { pin: pin ?? null, reason: why === '' ? null : why };
};

// One item taken off: its quantity and what it came to on the counter (after any offer).
export function lineVoid(line, pin, reason) {
  return { kind: 'line', productId: line.productId, quantity: Number(line.quantity), amount: Math.round(lineTotal(line) * 100) / 100, ...extra(pin, reason) };
}

// The whole bill cleared: how many items it had and its total.
export function billVoid(lines, total, pin, reason) {
  return { kind: 'bill', lines: lines.length, amount: Math.round(Number(total) * 100) / 100, ...extra(pin, reason) };
}

// The words for a removal in the owner's list: [key, values].
export function voidWhat(row) {
  if (row.kind === 'line') return ['retail.voids.whatLine', { name: row.name ?? '', quantity: Number(row.quantity) }];
  if (row.kind === 'held') return ['retail.voids.whatHeld', { name: row.name ?? '', count: row.lines }];
  return ['retail.voids.whatBill', { count: row.lines }];
}

// The query for a range of business days, like ?from=2026-12-01&to=2026-12-15 (empty: today).
export function rangeQuery(from, to) {
  const parts = [];
  if (from) parts.push(`from=${encodeURIComponent(from)}`);
  if (to) parts.push(`to=${encodeURIComponent(to)}`);
  return parts.length ? `?${parts.join('&')}` : '';
}
