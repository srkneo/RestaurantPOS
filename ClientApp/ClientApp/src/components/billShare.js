import { formatMoney } from '../ui/format';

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

// The bill as a short WhatsApp message with a link to view and print the bill.
export function billWhatsAppUrl(bill, t, feedbackLink = null, billLink = null) {
  const store = bill.store ?? {};
  const lines = [t('share.billTitle', { restaurant: store.restaurantName ?? '', number: bill.invoiceNumber })];
  // GST1a2: who the bill is made out to (name and address; customer GSTIN with SAC 996331 on a B2B bill).
  if (bill.buyerAddress) lines.push(t('share.billTo', { name: bill.customerName ?? '', address: bill.buyerAddress }));
  if (bill.buyerGstin) lines.push(t('share.billGstin', { gstin: bill.buyerGstin, sac: bill.sac ?? '' }));
  (bill.lines ?? []).forEach((line) => {
    lines.push(t('share.billLine', { qty: line.quantity, item: line.itemName, amount: formatMoney(line.amount) }));
  });
  if (Number(bill.discount) > 0) lines.push(t('share.billDiscount', { amount: formatMoney(bill.discount) }));
  lines.push(t('share.billTotal', { total: formatMoney(bill.total) }));
  if (bill.status === 'Paid') lines.push(t('share.billPaid'));
  else if (Number(bill.amountDue) > 0) lines.push(t('share.billDue', { amount: formatMoney(bill.amountDue) }));
  if (billLink) lines.push(t('share.billLink', { link: billLink }));
  if (feedbackLink) lines.push(t('share.billFeedback', { link: feedbackLink }));
  if (store.footer) lines.push(store.footer);
  const number = whatsAppNumber(bill.customerPhone);
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(lines.join('\n'))}`;
}
