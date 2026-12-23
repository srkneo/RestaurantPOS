// P7-03b (Mahesh, 15 Dec 2026): helpers for grocery wastage, the goods written off with a reason. The server
// (/api/retail/wastage, /api/retail/stock/{id}/damage) checks everything again.

export const WASTE_REASONS = ['expired', 'damaged', 'lost', 'own', 'other'];

export const reasonKey = (reason) => `retail.waste.reason.${WASTE_REASONS.includes(reason) ? reason : 'other'}`;

// The body of a write-off as { body } or { error } with the key of the message. quantity is already checked.
export function writeOffBody(quantity, reason, note) {
  const text = String(note ?? '').trim();
  if (!WASTE_REASONS.includes(reason)) return { error: 'retail.waste.pickReason' };
  if (reason === 'other' && !text) return { error: 'retail.stock.reasonNeeded' };
  return { body: { quantity, reason, note: text || null } };
}

// The kind of loss that the typed reason points to, picked for the owner until they pick one themselves.
const GUESSES = [
  ['expired', /expir|best before|date (over|gone|passed)|stale/],
  ['lost', /\blost\b|stolen|steal|theft|missing/],
  ['own', /own use|staff|home use|personal use/],
  ['damaged', /brok|break|damag|leak|torn|tear|wet|crush|burst|dent|\brat\b|insect|spoil|rotten|flood|melt/],
];
export function guessReason(text) {
  const s = String(text ?? '').toLowerCase();
  if (!s.trim()) return 'other';
  const hit = GUESSES.find(([, pattern]) => pattern.test(s));
  return hit ? hit[0] : 'other';
}

// The query of the report: no range asks the server for today's business day.
export function wastageQuery(range, reason) {
  const params = new URLSearchParams();
  if (range) {
    params.set('from', range.from);
    params.set('to', range.to);
  }
  if (reason) params.set('reason', reason);
  const query = params.toString();
  return query ? `?${query}` : '';
}

export const wastageUrl = (range, reason) => `/api/retail/wastage${wastageQuery(range, reason)}`;
export const wastageCsvUrl = (range, reason) => `/api/retail/wastage/csv${wastageQuery(range, reason)}`;

// Share of each reason in the total value, as whole percents; 0 when nothing was written off.
export function reasonShares(byReason, total) {
  const all = Number(total) || 0;
  return byReason.map((r) => ({ ...r, share: all > 0 ? Math.round((Number(r.value) / all) * 100) : 0 }));
}
