export const ESC = 0x1b;
export const GS = 0x1d;

export const init = () => new Uint8Array([ESC, 0x40]);
export const align = (n = 0) => new Uint8Array([ESC, 0x61, n & 0xff]);
export const bold = (on = true) => new Uint8Array([ESC, 0x45, on ? 1 : 0]);
export const feed = (n = 3) => new Uint8Array([ESC, 0x64, n & 0xff]);
export const cut = () => new Uint8Array([GS, 0x56, 0x42, 0x00]);
export const dotsFor = (widthMm) => (Number(widthMm) === 58 ? 384 : 576);

// BILL1b3: characters a line in the printer's own font (ESC/POS text): 32 on 58 mm paper, 48 on 80 mm.
export const columnsFor = (widthMm) => (Number(widthMm) === 58 ? 32 : 48);

// BILL1b3: cut a text into lines of at most cols characters, breaking between words; a word longer than a line is cut.
export function wrapText(str, cols) {
  const width = Math.max(1, Number(cols) || 48);
  const lines = [];
  let current = '';
  for (const word of String(str ?? '').split(' ')) {
    let rest = word;
    while (rest.length > width) {
      if (current) lines.push(current);
      current = '';
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    const joined = current ? `${current} ${rest}` : rest;
    if (joined.length <= width) {
      current = joined;
    } else {
      lines.push(current);
      current = rest;
    }
  }
  lines.push(current);
  return lines;
}

// BILL1b3: a left and a right text on one line of cols characters (a dish and its qty and amount): the right text
// stays on the first line and a long left text wraps under itself.
export function textRow(left, right, cols) {
  const width = Math.max(2, Number(cols) || 48);
  const end = String(right ?? '');
  if (!end) return wrapText(left, width);
  const [first, ...more] = wrapText(left, Math.max(1, width - end.length - 1));
  return [first.padEnd(width - end.length) + end, ...more];
}

export function text(str) {
  const bytes = [];
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code === 0x0d) continue;
    if (code === 0x0a || (code >= 0x20 && code <= 0x7e)) bytes.push(code);
    else bytes.push(0x3f);
  }
  return new Uint8Array(bytes);
}

export function concat(...arrays) {
  const parts = arrays.filter((a) => a && a.length > 0);
  const total = parts.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function getGreyPixels(canvas, targetWidth, targetHeight) {
  let source = canvas;
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    const scaled = document.createElement('canvas');
    scaled.width = targetWidth;
    scaled.height = targetHeight;
    const ctx = scaled.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(canvas, 0, 0, targetWidth, targetHeight);
      source = scaled;
    } else {
      const srcW = Math.max(1, canvas.width || targetWidth);
      const srcH = Math.max(1, canvas.height || targetHeight);
      const srcData = canvas.getContext?.('2d')?.getImageData?.(0, 0, srcW, srcH)?.data;
      const grey = new Float32Array(targetWidth * targetHeight).fill(255);
      if (srcData && srcData.length >= srcW * srcH * 4) {
        for (let y = 0; y < targetHeight; y++) {
          const sy = Math.min(srcH - 1, Math.floor((y * srcH) / targetHeight));
          for (let x = 0; x < targetWidth; x++) {
            const sx = Math.min(srcW - 1, Math.floor((x * srcW) / targetWidth));
            const idx = (sy * srcW + sx) * 4;
            const a = srcData[idx + 3] / 255;
            const l = 0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2];
            grey[y * targetWidth + x] = 255 * (1 - a) + l * a;
          }
        }
      }
      return grey;
    }
  }
  const rgba = source.getContext('2d').getImageData(0, 0, targetWidth, targetHeight).data;
  const grey = new Float32Array(targetWidth * targetHeight);
  for (let i = 0; i < grey.length; i++) {
    const idx = i * 4;
    const a = rgba[idx + 3] / 255;
    const l = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
    grey[i] = 255 * (1 - a) + l * a;
  }
  return grey;
}

// PRN7a: rows per GS v 0 command. Small bands: a packet lost over Bluetooth spoils one band, not the rest of the bill.
export const BAND_ROWS = 24;

// Encodes a canvas into GS v 0 raster bands of at most BAND_ROWS rows per command (bandRows up to 255).
export function imageBytes(canvas, widthDots, { floydSteinberg = false, bandRows = BAND_ROWS } = {}) {
  const rawWidth = widthDots || canvas.width || 384;
  const width = Math.max(8, Math.ceil(rawWidth / 8) * 8);
  const scale = canvas.width ? width / canvas.width : 1;
  const height = Math.max(1, Math.round((canvas.height || 1) * scale));
  const grey = getGreyPixels(canvas, width, height);

  if (floydSteinberg) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const old = grey[i];
        const next = old < 160 ? 0 : 255;
        grey[i] = next;
        const err = old - next;
        if (x + 1 < width) grey[i + 1] += (err * 7) / 16;
        if (y + 1 < height) {
          if (x > 0) grey[i + width - 1] += (err * 3) / 16;
          grey[i + width] += (err * 5) / 16;
          if (x + 1 < width) grey[i + width + 1] += err / 16;
        }
      }
    }
  }

  const bytesPerRow = width >> 3;
  const xL = bytesPerRow & 0xff;
  const xH = (bytesPerRow >> 8) & 0xff;
  const chunks = [];
  const bandHeight = Math.max(1, Math.min(255, Math.floor(Number(bandRows)) || BAND_ROWS));

  for (let yStart = 0; yStart < height; yStart += bandHeight) {
    const rows = Math.min(bandHeight, height - yStart);
    const block = new Uint8Array(8 + rows * bytesPerRow);
    block[0] = GS;
    block[1] = 0x76;
    block[2] = 0x30;
    block[3] = 0x00;
    block[4] = xL;
    block[5] = xH;
    block[6] = rows & 0xff;
    block[7] = (rows >> 8) & 0xff;

    for (let row = 0; row < rows; row++) {
      const y = yStart + row;
      const rowOffset = 8 + row * bytesPerRow;
      for (let x = 0; x < width; x++) {
        if (grey[y * width + x] < 160) {
          block[rowOffset + (x >> 3)] |= 1 << (7 - (x & 7));
        }
      }
    }
    chunks.push(block);
  }
  return concat(...chunks);
}

// PRN7b: QR codes the printer draws itself (GS ( k, model 2, error level M): a few bytes instead of a picture.
// size is the dot size of one QR square (1-16). Empty data or data over QR_MAX_BYTES gives no bytes (the QR is left out).
export const QR_MAX_BYTES = 700;

export function qrCode(data, size = 6) {
  const bytes = new TextEncoder().encode(String(data ?? ''));
  if (bytes.length === 0 || bytes.length > QR_MAX_BYTES) return new Uint8Array(0);
  const dot = Math.max(1, Math.min(16, Math.floor(Number(size)) || 6));
  const stored = bytes.length + 3;
  return concat(
    new Uint8Array([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]),
    new Uint8Array([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, dot]),
    new Uint8Array([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]),
    new Uint8Array([GS, 0x28, 0x6b, stored & 0xff, (stored >> 8) & 0xff, 0x31, 0x50, 0x30]),
    bytes,
    new Uint8Array([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]),
  );
}
