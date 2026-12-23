// P6-04b (Mahesh, 15 Dec 2026): the weighing scale's barcodes at the grocery counter. A scale prints 13 digits: the start the
// owner picked (20 to 29), the PLU in 5 digits, the weight in grams or the price in paise in 5 digits, and a check digit.
// The server reads the label (GET /api/retail/products/scale/{code}); the counter only decides when to ask it.
export const SCALE_PREFIXES = ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29'];
export const DEFAULT_PREFIX = '21';

export const prefixOf = (settings) => (SCALE_PREFIXES.includes(settings?.scalePrefix) ? settings.scalePrefix : DEFAULT_PREFIX);
export const valueOf = (settings) => (settings?.scaleValue === 'price' ? 'price' : 'weight');

// True when the code may be a scale label of this shop (switched on, 13 digits, the shop's start).
export function isScaleCode(code, settings) {
  if (!settings?.scaleLabels) return false;
  const text = String(code ?? '').trim();
  return /^\d{13}$/.test(text) && text.startsWith(prefixOf(settings));
}

// The label a scale would print, with its EAN-13 check digit (for the owner's example).
export function scaleLabel(prefix, plu, value) {
  const body = `${prefix}${String(plu).padStart(5, '0')}${String(value).padStart(5, '0')}`;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

// The PLU box of the product form: null when empty, or { error } when it is not a whole number from 1 to 99999.
export function pluOf(text) {
  const raw = String(text ?? '').trim();
  if (raw === '') return { plu: null };
  if (!/^\d{1,5}$/.test(raw) || Number(raw) < 1) return { error: 'retail.products.pluBad' };
  return { plu: Number(raw) };
}
