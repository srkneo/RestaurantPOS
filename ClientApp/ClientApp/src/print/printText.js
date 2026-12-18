import { translate } from '../i18n/I18nContext';
import { parseServerDate } from '../ui/format';

// Receipts use the outlet's print language, whatever language the cashier's screen shows.
export const printT = (lang) => (key, vars) => translate(lang, key, vars);

export const money = (value) => Number(value ?? 0).toFixed(2);

// Bills show India time, whatever the device clock says.
export function billDateTime(value) {
  const date = parseServerDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
  }).format(date);
}

// 2.5 -> "2.5", 9 -> "9" (half of the GST rate for CGST and SGST).
export const halfRate = (rate) => String(Number(rate) / 2);

// BILL1a2: the dish name without its options, and each option on its own line ("+ Extra cheese", "Crust: Thin").
// itemName holds "dish + options" (MenuOptions.BillName on the server); options come from the bill line (BILL1a1).
export function lineParts(line) {
  const name = String(line?.itemName ?? '');
  const options = String(line?.options ?? '').trim();
  if (!options) return { name, options: [] };
  const suffix = ` + ${options}`;
  const plus = name.indexOf(' + ');
  let base = name;
  if (name.endsWith(suffix)) base = name.slice(0, name.length - suffix.length);
  else if (plus > 0) base = name.slice(0, plus);
  const parts = options.split(', ').map((part) => part.trim()).filter(Boolean)
    .map((part) => (part.includes(': ') ? part : `+ ${part}`));
  return { name: base, options: parts };
}

// BILL1a2: pieces on the bill; a dish sold by weight is one line with quantity 1, so it counts as one.
// CHG1c: packing and delivery charges are not pieces.
export const totalQty = (lines) => (lines ?? []).filter((line) => !line.chargeKind)
  .reduce((sum, line) => sum + Math.max(0, Number(line.quantity) || 0), 0);

// BILL1a2: one line per payment ("Paid by UPI"); small change let go keeps its own words. CARD1: an old card payment
// never prints the word card.
export function paidLabel(t, method) {
  if (method === 'Waived') return t('print.waived');
  if (method === 'Advance') return t('print.paidAdvance');
  if (method === 'Cash' || method === 'Upi' || method === 'Points') return t('print.paidBy', { method: t(`print.method.${method}`) });
  return t('print.paidOther');
}
