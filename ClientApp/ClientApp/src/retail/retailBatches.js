// P7-04b (Mahesh, 15 Dec 2026): helpers for grocery batches and expiry dates. The server (/api/retail/batches and the
// supplier bill lines) checks everything again. Sales don't pick a batch: the shop sells the oldest expiry first.

export const MAX_BATCH = 40;
export const MAX_YEARS = 10;
export const DAY_CHOICES = [7, 15, 30, 60, 90];

// yyyy-mm-dd plus whole years, for the farthest expiry a pack can have.
export function addYears(day, years) {
  const [y, m, d] = String(day).split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  return `${y + years}-${pad(m)}-${pad(d)}`;
}

// The batch number and expiry typed on a bill line: {} when both are empty, { batchNo, expiryDate } when fine,
// or { error } with the key of the message. from is the bill date (yyyy-mm-dd).
export function batchFields(batchNo, expiryDate, from) {
  const no = String(batchNo ?? '').trim();
  const expiry = String(expiryDate ?? '').trim();
  if (no.length > MAX_BATCH) return { error: 'retail.batch.batchLong' };
  if (no && !expiry) return { error: 'retail.batch.expiryNeeded' };
  if (!expiry) return { value: {} };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return { error: 'retail.batch.expiryNeeded' };
  if (from && expiry < from) return { error: 'retail.batch.expiryBefore' };
  if (from && expiry > addYears(from, MAX_YEARS)) return { error: 'retail.batch.expiryFar' };
  return { value: { batchNo: no || null, expiryDate: expiry } };
}

// Adds the batch of each line to a supplier bill body made without one; lines and body.lines are in the same order
// (empty lines that did not come are skipped by productId). Returns { body } or { error, vars }.
export function withBatches(result, lines) {
  if (result.error) return result;
  const byProduct = new Map(lines.map((l, i) => [l.productId, { line: l, index: i }]));
  const out = [];
  for (const bodyLine of result.body.lines) {
    const { line, index } = byProduct.get(bodyLine.productId);
    const batch = batchFields(line.batchNo, line.expiryDate, result.body.billDate);
    if (batch.error) return { error: batch.error, vars: { line: index + 1 } };
    out.push({ ...bodyLine, ...batch.value });
  }
  return { body: { ...result.body, lines: out } };
}

export const statusKey = (status) => `retail.batch.status.${status === 'expired' || status === 'soon' ? status : 'ok'}`;

// "3 days left", "expires today" or "expired 4 days ago", as a key and its values.
export function daysText(daysLeft) {
  const n = Number(daysLeft);
  if (n === 0) return { key: 'retail.batch.today' };
  if (n < 0) return { key: 'retail.batch.ago', vars: { count: -n } };
  return { key: 'retail.batch.left', vars: { count: n } };
}

export function batchesUrl(days, all, q) {
  const params = new URLSearchParams();
  params.set('days', String(days));
  if (all) params.set('all', 'true');
  const text = String(q ?? '').trim();
  if (text) params.set('q', text);
  return `/api/retail/batches?${params.toString()}`;
}

// The body of a new batch for stock already in the shop, or { error } with the key of the message.
export function newBatchBody(productId, batchNo, expiryDate, quantity) {
  if (!String(expiryDate ?? '').trim()) return { error: 'retail.batch.expiryNeeded' };
  const batch = batchFields(batchNo, expiryDate, null);
  if (batch.error) return batch;
  return { body: { productId, batchNo: batch.value.batchNo, expiryDate: batch.value.expiryDate, quantity } };
}
