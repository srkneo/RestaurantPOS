import { align, columnsFor, concat, cut, feed, init, qrCode, text, textRow, wrapText } from './escpos';

// PRN7b (Mahesh, 13 Dec): with Print logo and pictures on bills OFF (the default) a direct print (Bluetooth, USB/serial,
// this app's printer, shop PC) is the printer's own text: no logo, no raster picture, English labels, and every QR code
// drawn by the printer itself (GS ( k). A cheap Bluetooth printer then gets a few hundred bytes instead of a big picture.

const ASCII = [[/₹\s?/g, 'Rs '], [/[·•]/g, '-'], [/[–—]/g, '-'], [/×/g, 'x'], [/[‘’]/g, "'"], [/[“”]/g, '"']];
const SKIP = new Set(['STYLE', 'SCRIPT']);

// One line of plain printer text: the rupee sign as Rs, a few common signs as ASCII, spaces squeezed.
export function plainLine(value) {
  let line = String(value ?? '');
  for (const [from, to] of ASCII) line = line.replaceAll(from, to);
  return line.replaceAll(/\s+/g, ' ').trim();
}

const centred = (line, cols) => ' '.repeat(Math.max(0, Math.floor((cols - line.length) / 2))) + line;
const hasClass = (el, name) => el?.classList?.contains(name) === true;
const ownText = (el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
// WIN1b: a grocery line's local name is Gujarati or Hindi, which the printer's own font does not have.
const cellText = (cell) => {
  const local = cell.querySelector('.retail-receipt-local');
  return plainLine(local ? cell.textContent.replace(local.textContent, '') : cell.textContent);
};
const cellTexts = (el) => Array.from(el.children).map(cellText);
const isRow = (el) => hasClass(el, 'receipt-row') || el.parentElement?.tagName === 'DL';

// A table: every row is the first cell on the left and the other cells on the right; a one-cell row (a dish option) alone.
function tableRows(table, row, add) {
  for (const tr of Array.from(table.querySelectorAll('tr'))) {
    const [first = '', ...rest] = cellTexts(tr);
    if (rest.length > 0) row(first, rest.join(' '));
    else if (first) add(first, false);
  }
}

// The receipt as the screen would print it, in order: { line } text lines of at most cols characters and { qr } codes.
// A QR image prints only when qrBySrc has its text (its src as key); the logo and any other picture are left out.
export function plainParts(root, cols, qrBySrc = {}) {
  const width = Math.max(8, Number(cols) || 48);
  const parts = [];
  const add = (line, centre) => {
    for (const piece of wrapText(line, width)) parts.push({ line: centre ? centred(piece, width) : piece });
  };
  const row = (left, right) => {
    for (const piece of textRow(left, right, width)) parts.push({ line: piece });
  };
  const walk = (node, centre) => {
    for (const el of Array.from(node?.children ?? [])) {
      if (SKIP.has(el.tagName)) continue;
      const inCentre = centre || hasClass(el, 'receipt-center') || hasClass(el, 'retail-receipt-head') || hasClass(el, 'retail-receipt-foot');
      if (el.tagName === 'IMG') {
        const data = qrBySrc[el.getAttribute('src') ?? ''];
        if (data && hasClass(el, 'receipt-qr')) parts.push({ qr: data });
      } else if (hasClass(el, 'receipt-line') || el.tagName === 'HR') {
        parts.push({ line: '-'.repeat(width) });
      } else if (isRow(el)) {
        const [left = '', ...right] = cellTexts(el);
        row(left, right.join(' '));
      } else if (el.tagName === 'TABLE') {
        tableRows(el, row, add);
      } else if (el.children.length > 0 && !ownText(el)) {
        walk(el, inCentre);
      } else {
        const line = plainLine(el.textContent);
        if (line) add(line, inCentre);
      }
    }
  };
  walk(root, hasClass(root, 'receipt-center'));
  if (parts.length === 0 && root) {
    const line = plainLine(root.textContent);
    if (line) add(line, false);
  }
  return parts;
}

// PRN7b: ESC/POS bytes of the receipt as plain text: ESC @, the lines, each QR centred with the printer's QR command,
// then feed and cut. 32 characters a line on 58 mm paper, 48 on 80 mm.
export function plainReceiptBytes(element, widthMm = 80, qrBySrc = {}) {
  const cols = columnsFor(widthMm);
  const qrSize = Number(widthMm) === 58 ? 5 : 6;
  const out = [init(), align(0)];
  let lines = [];
  const flush = () => {
    if (lines.length > 0) out.push(text(`${lines.join('\n')}\n`));
    lines = [];
  };
  for (const part of plainParts(element, cols, qrBySrc)) {
    if (part.qr) {
      flush();
      out.push(align(1), qrCode(part.qr, qrSize), text('\n'), align(0));
    } else {
      lines.push(part.line);
    }
  }
  flush();
  out.push(feed(3), cut());
  return concat(...out);
}
