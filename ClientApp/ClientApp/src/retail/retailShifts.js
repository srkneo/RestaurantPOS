// P6-01b (Mahesh, 15 Dec 2026): cashier shifts at the grocery counter. The drawer is counted by notes and coins; these
// helpers read what the cashier typed. A ₹20 or ₹10 note and coin count the same, so each value has one box.
export const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1];
export const MAX_PIECES = 10000;
export const MAX_OPENING = 100000;

// The opening cash typed, as { value } or { error } with the key of the message to show. Empty is not 0: the cashier types 0.
export function openingOf(text) {
  const raw = String(text ?? '').trim();
  if (raw === '') return { error: 'retail.shifts.openingNeeded' };
  if (!/^\d+(\.\d+)?$/.test(raw)) return { error: 'retail.shifts.amountNumbers' };
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { error: 'retail.shifts.amountDecimals' };
  const value = Number(raw);
  if (value > MAX_OPENING) return { error: 'retail.shifts.openingRange' };
  return { value };
}

// The count typed, by value ({ 500: '2' }): { counts, total } with only the values that have pieces, or { error, value }.
// An empty box is 0.
export function readCounts(form) {
  const counts = {};
  let total = 0;
  for (const value of DENOMINATIONS) {
    const raw = String(form?.[value] ?? '').trim();
    if (raw === '') continue;
    if (!/^\d+$/.test(raw) || Number(raw) > MAX_PIECES) return { error: 'retail.shifts.piecesWhole', value };
    const pieces = Number(raw);
    if (pieces > 0) {
      counts[value] = pieces;
      total += value * pieces;
    }
  }
  return { counts, total };
}

// Counted minus expected, to the paisa: below 0 the drawer is short, above 0 it has more than expected.
export function differenceOf(counted, expected) {
  return Math.round((Number(counted) - Number(expected)) * 100) / 100;
}

// The key of the words for a difference: ok, short or over.
export function differenceKey(difference) {
  if (difference == null) return null;
  if (difference < 0) return 'retail.shifts.short';
  if (difference > 0) return 'retail.shifts.over';
  return 'retail.shifts.even';
}
