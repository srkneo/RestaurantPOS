import { align, columnsFor, concat, cut, dotsFor, feed, imageBytes, init, text, wrapText } from './escpos';
import { renderToCanvas } from './renderReceipt';
import { plainReceiptBytes } from './plainText';

const hasNonAscii = (lines) => Array.isArray(lines) && lines.some((l) => /[^\x00-\x7f]/.test(String(l ?? '')));

export async function receiptBytes({ element = null, widthMm = 80, lang = 'en', textLines = null, textOnly = false, pictures = true, qrBySrc = {} } = {}) {
  if ((textOnly || !element) && lang === 'en' && Array.isArray(textLines) && !hasNonAscii(textLines)) {
    // BILL1b3: a text line longer than the paper (32 characters on 58 mm, 48 on 80 mm) wraps instead of running off.
    const cols = columnsFor(widthMm);
    const lines = textLines.flatMap((line) => wrapText(String(line ?? ''), cols));
    return concat(init(), align(0), text(`${lines.join('\n')}\n`), feed(3), cut());
  }
  // PRN7b: Print logo and pictures on bills OFF: the printer's own text and QR codes, no raster picture.
  if (!pictures && element) return plainReceiptBytes(element, widthMm, qrBySrc);
  const widthDots = dotsFor(widthMm);
  const canvas = await renderToCanvas(element, widthDots);
  return concat(init(), align(1), imageBytes(canvas, widthDots), feed(3), cut());
}
