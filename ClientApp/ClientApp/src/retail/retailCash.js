// GROCUI3 (22 Dec 2026): the round amounts a customer is likely to hand over for a bill, smallest first: ₹592 gives
// ₹600 and ₹1000. The exact amount is not among them (All cash fills that).
const NOTES = [10, 50, 100, 200, 500];

export function cashNotes(total, most = 4) {
  const paise = Math.round(Number(total) * 100);
  if (!Number.isFinite(paise) || paise <= 0) return [];
  const amounts = NOTES.map((note) => Math.ceil(paise / (note * 100)) * note).filter((amount) => amount * 100 > paise);
  return [...new Set(amounts)].sort((a, b) => a - b).slice(0, most);
}
