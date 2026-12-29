import { describe, expect, it } from 'vitest';
import { BitMatrix, QRCodeDecoderErrorCorrectionLevel, QRCodeEncoder } from '@zxing/library';
import QRCodeDecoder from '@zxing/library/esm/core/qrcode/decoder/Decoder';
import { qrRows, qrSvg } from './qr.js';

const LINK = 'upi://pay?pa=chai@upi&pn=%E0%AA%9A%E0%AA%BE&am=25.00&cu=INR&tn=INV%2F26-27%2F000001';
const read = (rows) => {
  const matrix = new BitMatrix(rows.length);
  rows.forEach((row, y) => row.forEach((dark, x) => { if (dark) matrix.set(x, y); }));
  return new QRCodeDecoder().decodeBitMatrix(matrix, null).getText();
};

describe('the QR code of the offline app', () => {
  it.each([LINK, 'a', `${LINK}&${'x'.repeat(400)}`, 'ચા ની કીટલી'])('can be read back: %s', (text) => expect(read(qrRows(text))).toBe(text));

  it('is a black and white SVG with a white edge of four squares', () => {
    const svg = qrSvg('a');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 29 29" width="174" height="174"/);
    expect(svg).toContain('M4 4h1v1h-1z');
    expect(svg.slice(svg.indexOf('#000'))).not.toMatch(/M[0-3] /);
    expect(QRCodeEncoder.encode('a', QRCodeDecoderErrorCorrectionLevel.M).getECLevel().toString()).toBe('M');
  });
});
