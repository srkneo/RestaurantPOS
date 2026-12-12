// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { columnsFor, wrapText, textRow, cut } from './escpos';
import { receiptBytes } from './receiptBytes';
import { printDocument, registerRoute, unregisterRoute } from './directPrint';
import { setPrinter } from './printerSetting';

// BILL1b3: ESC/POS text lines fit the paper (32 characters on 58 mm, 48 on 80 mm), a long dish keeps its qty and
// amount on the first line, and a direct printer gets this device's paper width and bill language.

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({
      getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }),
    }),
  })),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  unregisterRoute('bill1b3-fake');
});

const decode = (bytes) => String.fromCharCode(...bytes);
const NAME = 'Paneer Butter Masala Special Thali';

function mockBillApi(settings) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/bills/7') {
      return {
        ok: true,
        json: async () => ({
          id: 7, invoiceNumber: 'INV/1', tokenNumber: 1, orderType: 'Takeaway',
          issuedAt: '2026-12-07T01:00:00Z', status: 'Unpaid', printCount: 0,
          total: 100, taxableValue: 100, cgst: 0, sgst: 0, roundOff: 0, amountPaid: 0, amountDue: 100,
          lines: [{ itemName: 'Tea', quantity: 1, unitPrice: 100, amount: 100 }],
          payments: [], store: { restaurantName: 'Anand Tea' },
        }),
      };
    }
    if (url === '/api/print-settings') return { ok: true, json: async () => settings };
    if (url === '/api/bills/7/printed') return { ok: true, json: async () => ({}) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

function fakeRoute(sent) {
  registerRoute('bill1b3-fake', {
    available: () => true,
    label: 'Fake Printer',
    send: async (bytes, ctx) => sent.push(ctx),
  });
}

describe('BILL1b3 ESC/POS text in 32 or 48 columns', () => {
  it('uses 32 characters a line on 58 mm and 48 on 80 mm (and on an unknown width)', () => {
    expect(columnsFor(58)).toBe(32);
    expect(columnsFor('58')).toBe(32);
    expect(columnsFor(80)).toBe(48);
    expect(columnsFor(null)).toBe(48);
  });

  it('wraps between words and cuts a word longer than the line', () => {
    expect(wrapText(NAME, 16)).toEqual(['Paneer Butter', 'Masala Special', 'Thali']);
    expect(wrapText('X'.repeat(40), 32)).toEqual(['X'.repeat(32), 'X'.repeat(8)]);
    expect(wrapText('', 32)).toEqual(['']);
    expect(wrapText('Total Rs 100.00', 48)).toEqual(['Total Rs 100.00']);
  });

  it('keeps qty and amount on the first line of a long dish: 2 lines on 58 mm, 1 on 80 mm', () => {
    const narrow = textRow(NAME, '2  480.00', 32);
    expect(narrow).toEqual(['Paneer Butter Masala   2  480.00', 'Special Thali']);
    expect(narrow[0]).toHaveLength(32);
    const wide = textRow(NAME, '2  480.00', 48);
    expect(wide).toHaveLength(1);
    expect(wide[0]).toHaveLength(48);
    expect(wide[0].startsWith(NAME)).toBe(true);
    expect(wide[0].endsWith('2  480.00')).toBe(true);
    expect(textRow('Tea', '', 32)).toEqual(['Tea']);
  });

  it('wraps long English text lines to 32 columns on 58 mm (negative: the same line stays whole on 80 mm)', async () => {
    const line = `Visit again ${'A'.repeat(28)}`;
    const narrow = decode(await receiptBytes({ widthMm: 58, lang: 'en', textLines: ['AllInOne POS', line] }));
    expect(narrow).toContain(`AllInOne POS\nVisit again\n${'A'.repeat(28)}\n`);
    const wide = decode(await receiptBytes({ widthMm: 80, lang: 'en', textLines: ['AllInOne POS', line] }));
    expect(wide).toContain(`AllInOne POS\n${line}\n`);
    expect(wide.slice(-4)).toBe(decode(cut()));
  });

  it('sends this device paper width and bill language to a direct printer', async () => {
    const sent = [];
    fakeRoute(sent);
    setPrinter({ route: 'bill1b3-fake', widthMm: 58, lang: 'gu' });
    mockBillApi({ paperWidth: 80, printLanguage: 'en', upiReady: false });
    const res = await printDocument({ kind: 'bill', id: 7 });
    expect(res.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].widthMm).toBe(58);
    expect(sent[0].lang).toBe('gu');
  });

  it('a direct printer without a device choice prints with the shop setting (negative)', async () => {
    const sent = [];
    fakeRoute(sent);
    setPrinter({ route: 'bill1b3-fake' });
    mockBillApi({ paperWidth: 80, printLanguage: 'hi', upiReady: false });
    const res = await printDocument({ kind: 'bill', id: 7 });
    expect(res.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].widthMm).toBe(80);
    expect(sent[0].lang).toBe('hi');
  });
});
