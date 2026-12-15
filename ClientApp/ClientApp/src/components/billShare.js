import { formatMoney } from '../ui/format';
import { billDateTime, halfRate } from '../print/printText';

// Clean a 10-digit Indian mobile starting 6-9 (accepts spaces, dashes, and +91 / 91 / 0 prefix); null if invalid.
export function cleanIndianMobile(phone) {
  const compact = String(phone ?? '').trim().replace(/[\s-]+/g, '');
  if (!compact) return null;
  let local = compact;
  if (local.startsWith('+91')) local = local.slice(3);
  else if (local.length === 12 && local.startsWith('91')) local = local.slice(2);
  else if (local.length === 11 && local.startsWith('0')) local = local.slice(1);
  return /^[6-9]\d{9}$/.test(local) ? local : null;
}

// Indian mobile number for wa.me (country code, digits only), or null when the bill has none.
export function whatsAppNumber(phone) {
  const clean = cleanIndianMobile(phone);
  return clean ? `91${clean}` : null;
}

// GST1c: the kind of a GST bill (tax invoice or bill of supply); a No GST bill has none.
const KIND_KEYS = { Regular: 'share.billKindRegular', Composition: 'share.billKindComposition' };

// GST1c: taxable value and CGST/SGST per rate of a Regular GST bill, as on the printed bill.
function taxLines(bill, t) {
  if (bill.taxMode !== 'Regular') return [];
  const lines = [t('share.billTaxable', { amount: formatMoney(bill.taxableValue) })];
  (bill.taxSummary ?? []).filter((row) => Number(row.taxRate) > 0).forEach((row) => {
    lines.push(t('share.billCgst', { rate: halfRate(row.taxRate), amount: formatMoney(row.cgst) }));
    lines.push(t('share.billSgst', { rate: halfRate(row.taxRate), amount: formatMoney(row.sgst) }));
  });
  return lines;
}

// The bill as a short WhatsApp message with a link to view and print the bill.
// GST1c: a GST bill also names its kind, the outlet GSTIN and FSSAI number, the date, the taxable value with CGST and
// SGST per rate, the round-off and the tax note (composition line or items outside GST), like the printed bill.
export function billWhatsAppUrl(bill, t, feedbackLink = null, billLink = null) {
  const store = bill.store ?? {};
  const lines = [t('share.billTitle', { restaurant: store.restaurantName ?? '', number: bill.invoiceNumber })];
  if (KIND_KEYS[bill.taxMode]) lines.push(t(KIND_KEYS[bill.taxMode]));
  if (store.gstin) lines.push(t('share.billStoreGstin', { gstin: store.gstin }));
  if (store.fssai) lines.push(t('share.billFssai', { fssai: store.fssai }));
  const date = billDateTime(bill.issuedAt);
  if (date) lines.push(t('share.billDate', { date }));
  // GST1a2: who the bill is made out to (name and address; customer GSTIN with SAC 996331 on a B2B bill).
  if (bill.buyerAddress) lines.push(t('share.billTo', { name: bill.customerName ?? '', address: bill.buyerAddress }));
  if (bill.buyerGstin) lines.push(t('share.billGstin', { gstin: bill.buyerGstin, sac: bill.sac ?? '' }));
  (bill.lines ?? []).forEach((line) => {
    // CHG1b: packing and delivery charge lines in the reader's language.
    const item = line.chargeKind ? t(`print.charge${line.chargeKind}`) : line.itemName;
    lines.push(t('share.billLine', { qty: line.quantity, item, amount: formatMoney(line.amount) }));
  });
  // BOGO1b: the free pieces, before the bill discount.
  if (Number(bill.buyOneGetOneValue) > 0) lines.push(t('share.billBogo', { amount: formatMoney(bill.buyOneGetOneValue) }));
  if (Number(bill.discount) > 0) lines.push(t('share.billDiscount', { amount: formatMoney(bill.discount) }));
  // COMP1b: the value given free, with its reason.
  if (Number(bill.complimentaryValue) > 0) lines.push(t('share.billComplimentary', { amount: formatMoney(bill.complimentaryValue), reason: bill.complimentaryReason ?? '' }));
  lines.push(...taxLines(bill, t));
  if (Number(bill.roundOff ?? 0) !== 0) lines.push(t('share.billRoundOff', { amount: formatMoney(bill.roundOff) }));
  lines.push(t('share.billTotal', { total: formatMoney(bill.total) }));
  if (bill.status === 'Paid') lines.push(t('share.billPaid'));
  else if (Number(bill.amountDue) > 0) lines.push(t('share.billDue', { amount: formatMoney(bill.amountDue) }));
  if (bill.taxNote) lines.push(bill.taxNote);
  if (billLink) lines.push(t('share.billLink', { link: billLink }));
  if (feedbackLink) lines.push(t('share.billFeedback', { link: feedbackLink }));
  if (store.footer) lines.push(store.footer);
  const number = whatsAppNumber(bill.customerPhone);
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(lines.join('\n'))}`;
}
