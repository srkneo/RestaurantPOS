// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { ESC, GS, init, align, bold, text, feed, cut, dotsFor, imageBytes, concat } from './escpos';
import { receiptBytes } from './receiptBytes';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({
      getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }),
    }),
  })),
}));

function fakeCanvas(width, height, pixelFn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = pixelFn(x, y);
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }
  return {
    width,
    height,
    getContext: () => ({ getImageData: () => ({ data }) }),
  };
}

describe('PRN0 ESC/POS encoder', () => {
  it('encodes init, align, bold, text, feed and cut bytes accurately', () => {
    expect(Array.from(init())).toEqual([ESC, 0x40]);
    expect(Array.from(align(0))).toEqual([ESC, 0x61, 0]);
    expect(Array.from(align(1))).toEqual([ESC, 0x61, 1]);
    expect(Array.from(bold(true))).toEqual([ESC, 0x45, 1]);
    expect(Array.from(bold(false))).toEqual([ESC, 0x45, 0]);
    expect(Array.from(feed(3))).toEqual([ESC, 0x64, 3]);
    expect(Array.from(cut())).toEqual([GS, 0x56, 0x42, 0x00]);
    expect(Array.from(text('Hi \u20b9\n'))).toEqual([0x48, 0x69, 0x20, 0x3f, 0x0a]);
    expect(Array.from(concat(init(), cut()))).toEqual([ESC, 0x40, GS, 0x56, 0x42, 0x00]);
  });

  it('maps 58 mm to 384 dots and 80 mm to 576 dots', () => {
    expect(dotsFor(58)).toBe(384);
    expect(dotsFor(80)).toBe(576);
  });

  it('encodes a 16x2 half-black canvas with exact GS v 0 header and MSB-first bits', () => {
    const canvas = fakeCanvas(16, 2, (x) => (x < 8 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const bytes = imageBytes(canvas, 16);
    expect(Array.from(bytes)).toEqual([
      GS, 0x76, 0x30, 0x00, 2, 0, 2, 0,
      0xff, 0x00,
      0xff, 0x00,
    ]);
  });

  it('splits a 300-row image into chunks of 255 + 45 rows when bandRows is 255', () => {
    const canvas = fakeCanvas(8, 300, () => [0, 0, 0, 255]);
    const bytes = imageBytes(canvas, 8, { bandRows: 255 });
    expect(bytes[0]).toBe(GS);
    expect(bytes[4]).toBe(1);
    expect(bytes[6]).toBe(255);
    const secondOffset = 8 + 255;
    expect(bytes[secondOffset]).toBe(GS);
    expect(bytes[secondOffset + 6]).toBe(45);
    expect(bytes.length).toBe(8 + 255 + 8 + 45);
  });

  it('renders Gujarati/Hindi bills as GS v 0 image bytes and allows English-only text mode', async () => {
    const fakeEl = document.createElement('div');
    const guBytes = await receiptBytes({ element: fakeEl, widthMm: 58, lang: 'gu' });
    expect(guBytes[0]).toBe(ESC);
    expect(Array.from(guBytes)).toContain(GS);
    expect(guBytes.slice(-4)).toEqual(cut());

    const enBytes = await receiptBytes({
      widthMm: 80,
      lang: 'en',
      textLines: ['AllInOne POS', 'Total Rs 100.00'],
    });
    const decoded = String.fromCharCode(...enBytes);
    expect(decoded).toContain('AllInOne POS\nTotal Rs 100.00\n');
    expect(enBytes.slice(-4)).toEqual(cut());
  });
});
