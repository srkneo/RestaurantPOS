import { formatMoney } from '../ui/format';

// P6-03b (Mahesh, 15 Dec 2026): the e-bill. After payment the cashier can type the customer's mobile number and send the
// bill as a WhatsApp or SMS message from the counter's own WhatsApp or phone. Nothing is sent by the server and the number
// is not saved.

const MAX_ITEMS = 40;

// A 10-digit Indian mobile number (starts 6 to 9), from text like "+91 98250 11111" or "098250-11111"; null otherwise.
export function mobileOf(text) {
  let digits = String(text ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

const qty = (line) => String(Number(line.quantity));

// EBILL1 (owner, 23 Dec 2026): the address of the bill for the customer's phone. A shop PC without its own address on the internet has none:
// nobody outside the shop could open it.
export function publicOrigin({ protocol, hostname, origin } = window.location) {
  const inside = !hostname.includes('.') || hostname.endsWith('.local') || /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(hostname);
  return protocol === 'https:' && !inside ? origin : null;
}

export function billLink(token, location = window.location) {
  const origin = publicOrigin(location);
  return token && origin ? `${origin}/bill/shop/${token}` : null;
}

// The bill as a short message, in the counter's language (t from useT). With a link the items are behind it, else they are in the message.
export function billText(bill, store, t, link = null) {
  const rows = [];
  const shop = store?.shopName || store?.outletName || '';
  if (shop) rows.push(shop);
  const when = bill.paidAt ? new Date(bill.paidAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  rows.push(t('retail.ebill.billLine', { number: bill.billNo ?? bill.number ?? '', time: when }).trim());
  const lines = bill.lines ?? [];
  if (!link) {
    rows.push('');
    lines.slice(0, MAX_ITEMS).forEach((line) => rows.push(t('retail.ebill.itemLine', { name: line.name, quantity: qty(line), amount: formatMoney(line.total) })));
    if (lines.length > MAX_ITEMS) rows.push(t('retail.ebill.more', { count: lines.length - MAX_ITEMS }));
    rows.push('');
  }
  if (Number(bill.discount) > 0) rows.push(t('retail.ebill.discount', { amount: formatMoney(bill.discount) }));
  rows.push(t('retail.ebill.total', { amount: formatMoney(bill.total), count: lines.length }));
  if (Number(bill.saving) > 0) rows.push(t('retail.ebill.saved', { amount: formatMoney(bill.saving) }));
  const paid = [];
  if (Number(bill.cash) > 0) paid.push(t('retail.ebill.cash', { amount: formatMoney(Number(bill.cash) - Number(bill.change ?? 0)) }));
  if (Number(bill.upi) > 0) paid.push(t('retail.ebill.upi', { amount: formatMoney(bill.upi) }));
  if (Number(bill.khata) > 0) paid.push(t('retail.ebill.khata', { amount: formatMoney(bill.khata) }));
  if (paid.length) rows.push(t('retail.ebill.paid', { parts: paid.join(', ') }));
  if (link) rows.push('', t('retail.ebill.link', { link }));
  else if (store?.gstin) rows.push(t('retail.receipt.gstin', { gstin: store.gstin }));
  rows.push('');
  rows.push(store?.footer || t('retail.ebill.thanks'));
  return rows.join('\n');
}

export const whatsappLink = (mobile, text) => `https://wa.me/91${mobile}?text=${encodeURIComponent(text)}`;
export const smsLink = (mobile, text) => `sms:+91${mobile}?body=${encodeURIComponent(text)}`;
