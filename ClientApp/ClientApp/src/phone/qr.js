import { EncodeHintType, QRCodeDecoderErrorCorrectionLevel, QRCodeEncoder } from '@zxing/library';

// OFFA8: a QR code as an SVG, drawn on the phone (the server uses QRCoder for the same picture, also with correction level M).
export function qrRows(text) {
  const matrix = QRCodeEncoder.encode(text, QRCodeDecoderErrorCorrectionLevel.M, new Map([[EncodeHintType.CHARACTER_SET, 'UTF-8']])).getMatrix();
  return Array.from({ length: matrix.getHeight() }, (_, y) => Array.from({ length: matrix.getWidth() }, (__, x) => matrix.get(x, y) === 1));
}

const EDGE = 4;
export function qrSvg(text) {
  const rows = qrRows(text);
  const size = rows.length + 2 * EDGE;
  const path = rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + EDGE} ${y + EDGE}h1v1h-1z` : ''))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 6}" height="${size * 6}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
}
