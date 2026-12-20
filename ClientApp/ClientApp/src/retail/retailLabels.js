// RTL10 (Mahesh, 15 Dec 2026): shelf price labels for grocery products, our own design: big selling price, MRP beside
// it, the saving, and the product's EAN-13 barcode drawn as bars so a scanner can read it off the shelf.

export const MAX_COPIES = 50;
export const MAX_LABELS = 200;
export const SIZES = ['small', 'strip'];
const LOOSE = ['kg', 'litre'];

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

// True for 13 digits whose last digit is the EAN-13 check digit.
export function isEan13(code) {
  if (!/^\d{13}$/.test(String(code ?? ''))) return false;
  const d = String(code).split('').map(Number);
  const sum = d.slice(0, 12).reduce((s, n, i) => s + n * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === d[12];
}

// The 95 bar modules of an EAN-13 code ('1' = dark), or null when the code is not a valid EAN-13.
export function ean13Bars(code) {
  if (!isEan13(code)) return null;
  const d = String(code).split('').map(Number);
  const parity = PARITY[d[0]];
  let bars = '101';
  for (let i = 1; i <= 6; i++) bars += (parity[i - 1] === 'L' ? L : G)[d[i]];
  bars += '01010';
  for (let i = 7; i <= 12; i++) bars += R[d[i]];
  return bars + '101';
}

// Runs of dark modules as [start, width], so the drawing needs few rectangles.
export function barRuns(bars) {
  const runs = [];
  for (let i = 0; i < bars.length; i++) {
    if (bars[i] !== '1') continue;
    let j = i;
    while (j < bars.length && bars[j] === '1') j++;
    runs.push([i, j - i]);
    i = j - 1;
  }
  return runs;
}

// What one label shows for a product.
export function labelOf(product) {
  const mrp = Number(product.mrp ?? 0);
  const price = Number(product.sellingPrice ?? 0);
  const barcode = (product.barcodes ?? []).find(isEan13) ?? null;
  return {
    name: product.name,
    localName: product.localName || null,
    mrp,
    price,
    saving: Math.max(0, Math.round((mrp - price) * 100) / 100),
    perUnit: LOOSE.includes(product.unit) ? product.unit : null,
    barcode,
    code: barcode ? null : (product.barcodes?.[0] ?? product.shortCode ?? null),
  };
}

// The copies typed for one row: { value } or { error } with the key of the message.
export function copiesOf(text) {
  const t = String(text ?? '').trim();
  if (!/^\d+$/.test(t)) return { error: 'retail.labels.badCopies' };
  const n = Number(t);
  if (n < 1 || n > MAX_COPIES) return { error: 'retail.labels.badCopies' };
  return { value: n };
}

// Adds a product to the sheet (or one more copy when it is already there).
export function addToSheet(sheet, product) {
  const found = sheet.find((row) => row.product.id === product.id);
  if (found) return sheet.map((row) => (row === found ? { ...row, copies: String((copiesOf(row.copies).value ?? 0) + 1) } : row));
  return [...sheet, { product, copies: '1' }];
}

// Every label to print, in sheet order, or { error } when a row's copies are wrong or the sheet is too long.
export function sheetLabels(sheet) {
  const labels = [];
  for (const row of sheet) {
    const copies = copiesOf(row.copies);
    if (copies.error) return { error: copies.error, name: row.product.name };
    for (let i = 0; i < copies.value; i++) labels.push({ key: `${row.product.id}-${i}`, ...labelOf(row.product) });
  }
  if (labels.length === 0) return { error: 'retail.labels.empty' };
  if (labels.length > MAX_LABELS) return { error: 'retail.labels.tooMany' };
  return { labels };
}
