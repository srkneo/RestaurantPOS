// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { toCanvas } from 'html-to-image';
import { printDocument, registerRoute, unregisterRoute } from './directPrint';
import { setPrinter } from './printerSetting';
import { GS, qrCode, QR_MAX_BYTES } from './escpos';
import { plainLine, plainParts, plainReceiptBytes } from './plainText';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

// PRN7b (Mahesh, 13 Dec): Print logo and pictures on bills is OFF by default. Then a direct print is the printer's own
// text (no GS v 0 picture, labels in English) and the QR codes are drawn by the printer (GS ( k).

const BILL = {
  id: 7, invoiceNumber: 'INV/42', tokenNumber: 12, orderType: 'Takeaway', orderLabel: 'Takeaway',
  issuedAt: '2026-12-07T01:00:00Z', status: 'Unpaid', printCount: 0, taxMode: 'None',
  itemsTotal: 125, total: 125, taxableValue: 125, roundOff: 0, amountPaid: 0, amountDue: 125,
  lines: [{ itemName: 'Masala Tea', quantity: 1, unitPrice: 125, amount: 125 }],
  payments: [], store: { restaurantName: 'Anand Tea' },
};
const SETTINGS = { paperWidth: 58, printLanguage: 'gu', upiReady: true, reviewReady: true, logoOnBill: true, billQrOnBill: true };
const QR_TEXTS = { upi: 'upi://pay?pa=anand@okaxis&am=125.00', feedback: null, review: 'https://g.page/r/anand', billLink: 'http://localhost:3000/bill/abc' };
const ROUTE = 'prn7b-fake';

const decode = (bytes) => String.fromCharCode(...bytes);
const indexOf = (bytes, seq) => {
  for (let i = 0; i + seq.length <= bytes.length; i++) {
    if (seq.every((b, j) => bytes[i + j] === b)) return i;
  }
  return -1;
};
const PICTURE = [GS, 0x76, 0x30];
const PRINTER_QR = [GS, 0x28, 0x6b];

function mockApi(settings, { qrStatus = 200 } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url: String(url), method: options?.method ?? 'GET' });
    if (url === '/api/bills/7') return { ok: true, status: 200, json: async () => BILL };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => settings };
    if (String(url).startsWith('/api/bills/7/qr-texts')) return { ok: qrStatus === 200, status: qrStatus, json: async () => QR_TEXTS };
    if (url === '/api/bills/7/printed') return { ok: true, status: 200, json: async () => ({}) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

function fakeRoute() {
  const sent = [];
  registerRoute(ROUTE, { available: () => true, label: 'Fake printer', wants: 'bytes', send: async (bytes, ctx) => sent.push({ bytes: Array.from(bytes), ctx }) });
  setPrinter({ route: ROUTE });
  return sent;
}

beforeEach(() => {
  localStorage.clear();
  toCanvas.mockClear();
});

afterEach(() => {
  unregisterRoute(ROUTE);
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('PRN7b plain-text direct prints', () => {
  it('setting off: no GS v 0 picture, QR codes with GS ( k, English labels, no logo', async () => {
    const sent = fakeRoute();
    const calls = mockApi({ ...SETTINGS, picturesOnBill: false });
    const res = await printDocument({ kind: 'bill', id: 7 });
    expect(res.ok).toBe(true);
    expect(sent).toHaveLength(1);
    const bytes = sent[0].bytes;
    expect(indexOf(bytes, PICTURE)).toBe(-1);
    expect(indexOf(bytes, PRINTER_QR)).toBeGreaterThan(-1);
    expect(toCanvas).not.toHaveBeenCalled();
    const printed = decode(bytes);
    expect(printed).toContain('upi://pay?pa=anand@okaxis&am=125.00');
    expect(printed).toContain('https://g.page/r/anand');
    expect(printed).toContain('http://localhost:3000/bill/abc');
    expect(printed).toContain('Anand Tea');
    expect(printed).toContain('Masala Tea');
    // English labels although the shop prints in Gujarati; the rupee sign prints as Rs.
    expect(printed).toContain('TOTAL');
    expect(printed).toContain('Rs 125.00');
    expect(printed).not.toContain('₹');
    expect(calls.filter((c) => c.url.startsWith('/api/bills/7/qr-texts'))).toHaveLength(1);
    expect(calls.filter((c) => c.url === '/api/bills/7/printed' && c.method === 'POST')).toHaveLength(1);
  });

  it('an older server without the setting prints plain text too (off by default)', async () => {
    const sent = fakeRoute();
    mockApi(SETTINGS);
    expect((await printDocument({ kind: 'bill', id: 7 })).ok).toBe(true);
    expect(indexOf(sent[0].bytes, PICTURE)).toBe(-1);
    expect(toCanvas).not.toHaveBeenCalled();
  });

  it('a test print with the setting off has no picture either', async () => {
    const sent = fakeRoute();
    mockApi({ paperWidth: 80, printLanguage: 'en', picturesOnBill: false });
    expect((await printDocument({ kind: 'test' })).ok).toBe(true);
    expect(indexOf(sent[0].bytes, PICTURE)).toBe(-1);
    expect(decode(sent[0].bytes)).toContain('AllInOne POS');
  });

  it('negative: QR texts the server cannot give leave the QR codes out, the bill still prints', async () => {
    const sent = fakeRoute();
    mockApi({ ...SETTINGS, picturesOnBill: false }, { qrStatus: 500 });
    expect((await printDocument({ kind: 'bill', id: 7 })).ok).toBe(true);
    expect(indexOf(sent[0].bytes, PRINTER_QR)).toBe(-1);
    expect(indexOf(sent[0].bytes, PICTURE)).toBe(-1);
    expect(decode(sent[0].bytes)).toContain('Anand Tea');
  });

  it('setting on: the picture print with the logo is used and no QR texts are asked for', async () => {
    const sent = fakeRoute();
    const calls = mockApi({ ...SETTINGS, picturesOnBill: true });
    expect((await printDocument({ kind: 'bill', id: 7 })).ok).toBe(true);
    expect(indexOf(sent[0].bytes, PICTURE)).toBeGreaterThan(-1);
    expect(toCanvas).toHaveBeenCalledTimes(1);
    const element = toCanvas.mock.calls[0][0];
    expect(element.querySelector('[data-testid="bill-logo"]')).not.toBeNull();
    expect(calls.some((c) => c.url.startsWith('/api/bills/7/qr-texts'))).toBe(false);
  });

  it('plainParts keeps the amount on the right, centres the shop name and leaves out the logo and a QR without text', () => {
    const root = document.createElement('div');
    const center = (...children) => {
      const box = document.createElement('div');
      box.className = 'receipt-center';
      box.append(...children);
      return box;
    };
    const el = (tag, className, textContent = '') => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (textContent) node.textContent = textContent;
      return node;
    };
    const img = (className, src) => {
      const node = el('img', className);
      node.setAttribute('src', src);
      return node;
    };
    const total = el('div', 'receipt-row');
    total.append(el('span', '', 'TOTAL'), el('span', '', '₹125.00'));
    root.append(
      center(img('receipt-logo', '/logo'), el('div', '', 'Anand Tea')),
      el('div', 'receipt-line'),
      total,
      center(img('receipt-qr', '/qr1'), el('div', 'receipt-note', 'Scan to pay')),
      img('receipt-qr', '/qr2'),
    );
    expect(plainParts(root, 32, { '/qr1': 'upi://pay?pa=a@b' })).toEqual([
      { line: `${' '.repeat(11)}Anand Tea` },
      { line: '-'.repeat(32) },
      { line: `TOTAL${' '.repeat(18)}Rs 125.00` },
      { qr: 'upi://pay?pa=a@b' },
      { line: `${' '.repeat(10)}Scan to pay` },
    ]);
    const bytes = Array.from(plainReceiptBytes(root, 58, {}));
    expect(indexOf(bytes, PRINTER_QR)).toBe(-1);
    expect(bytes.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(bytes.slice(-4)).toEqual([GS, 0x56, 0x42, 0x00]);
  });

  it('plainLine turns the rupee sign and dots into plain letters', () => {
    expect(plainLine('Takeaway · Ravi  ₹ 40')).toBe('Takeaway - Ravi Rs 40');
    expect(plainLine(null)).toBe('');
  });

  it('qrCode: model 2, dot size, level M, the data, print; empty or too long data gives nothing (negative)', () => {
    const q = Array.from(qrCode('ABC', 5));
    expect(q.slice(0, 9)).toEqual([GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0]);
    expect(q.slice(9, 17)).toEqual([GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 5]);
    expect(q.slice(17, 25)).toEqual([GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31]);
    expect(q.slice(25, 36)).toEqual([GS, 0x28, 0x6b, 6, 0, 0x31, 0x50, 0x30, 65, 66, 67]);
    expect(q.slice(36)).toEqual([GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30]);
    expect(qrCode('')).toHaveLength(0);
    expect(qrCode('x'.repeat(QR_MAX_BYTES + 1))).toHaveLength(0);
    expect(Array.from(qrCode('x', 99)).slice(9, 17)).toEqual([GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 16]);
  });
});
