import { describe, expect, it, vi } from 'vitest';
import { hasSqlite } from '../testDb.js';
import { openShop } from '../testShop.js';
import { score, wordsOf } from './billNames.js';
import { scanBill } from '../online.js';

const sure = (a, b) => score(wordsOf(a), wordsOf(b)) >= 0.75;
const LINES = [{ name: 'AMUL BUTTER 100GM', quantity: 12, rate: 48 }, { name: 'Some printed name', quantity: 5, rate: 245, barcode: '8901234567890' }, { name: 'PRLE G 80', quantity: 10, rate: 9, batchNo: 'B7', expiryDate: '2027-02-28' }];
const PHOTO = '/api/retail/purchases/photo';

describe('OFFA20e names on a supplier bill, as on the server', () => {
  it.each([
    ['AMUL BUTTER 100GM', 'Amul Butter 100 g', true], ['Tata Salt 1kg', 'Tata Salt 1 Kgs', true], ['ગોળ 500g', 'ગોળ 500 ગ્રામ', true],
    ['Amul Butter 500g', 'Amul Butter 100 g', false], ['Fortune Oil 1 l', 'Atta 5 kg', false], ['', 'Atta 5 kg', false], ['constructor', 'Atta 5 kg', false],
  ])('%s and %s: %s', (bill, product, same) => { expect(sure(bill, product)).toBe(same); });
});

describe.skipIf(!hasSqlite)('OFFA20e a supplier bill from photos', () => {
  async function shop() {
    const s = await openShop({ type: 'grocery' });
    const add = (name, more = {}) => s.good('POST', '/api/retail/products', { name, mrp: 60, sellingPrice: 55, gstRate: 5, unit: 'pack', barcodes: [], ...more }, 201);
    const [butter, big, atta, parle] = [add('Amul Butter 100 g'), add('Amul Butter 500 g'), add('Atta 5 kg', { barcodes: ['8901234567890'] }), add('Parle G Biscuit 80 g')];
    add('Amul Butter 100 gm old', { isActive: false });
    return { ...s, butter, big, atta, parle };
  }
  it('finds the products by barcode and name, and knows a picked name the next time', async () => {
    const s = await shop();
    const bill = s.good('POST', PHOTO, { supplier: 'Shree Traders', billNo: 'ST-101', leftToday: 9, lines: LINES });
    expect([bill.supplier, bill.billNo, bill.leftToday]).toEqual(['Shree Traders', 'ST-101', 9]);
    expect(bill.lines.map((l) => l.product?.id ?? null)).toEqual([s.butter.id, s.atta.id, null]);
    expect(bill.lines[2]).toMatchObject({ name: 'PRLE G 80', quantity: 10, rate: 9, batchNo: 'B7', expiryDate: '2027-02-28', choices: [{ id: s.parle.id, name: 'Parle G Biscuit 80 g' }] });
    expect(s.call('POST', `${PHOTO}/names`, { names: [{ name: ' PRLE  G 80 ', productId: s.parle.id }, { name: 'other', productId: 99999 }] }).status).toBe(204);
    expect(s.good('POST', PHOTO, { lines: LINES }).lines[2].product.id).toBe(s.parle.id);
    expect(s.good('GET', '/api/retail/purchases')).toEqual([]);
  });
  it('keeps the newest names, 1000 letters at most, and leaves out lines without a quantity or price (negative)', async () => {
    const s = await shop();
    s.call('POST', `${PHOTO}/names`, { names: Array.from({ length: 20 }, (_, i) => ({ name: `${'x'.repeat(90)} ${i + 1}`, productId: s.butter.id })) });
    const kept = s.db.all('SELECT bill_names AS n FROM g_product WHERE id = ?', [s.butter.id])[0].n;
    expect(kept.length).toBeLessThanOrEqual(1000);
    expect(kept.split('\n')[0]).toMatch(/ 20$/);
    expect(s.good('POST', PHOTO, { lines: [{ name: 'A', quantity: 0, rate: 1 }, { name: '', quantity: 1, rate: 1 }, null] }).lines).toEqual([]);
    expect(s.call('POST', `${PHOTO}/names`, {}).status).toBe(204);
  });
});

describe('OFFA20e the photos go to our server only for this', () => {
  const page = (onLine = true) => ({ navigator: { onLine }, crypto, localStorage: { getItem: () => null, setItem: () => {} } });
  const answers = (status, body) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  it('sends the photos and gives the lines back', async () => {
    const send = answers(200, { lines: LINES });
    const form = new FormData();
    expect(await scanBill(page(), send, form)).toEqual({ status: 200, body: { lines: LINES } });
    expect(send.mock.calls[0][0]).toMatch(/^https:\/\/vyompos\.in\/api\/offline-app\/bill-scan\?phone=[0-9a-f]{32}$/);
    expect(send.mock.calls[0][1].body).toBe(form);
  });
  it.each([
    [400, { message: 'Each photo must be at most 5 MB.' }, 400, 'Each photo must be at most 5 MB.'], [422, { message: 'No products were found.' }, 422, 'No products were found.'],
    [429, { message: 'x' }, 429, 'No more bills can be read today. Try again tomorrow, or type the bill.'], [404, null, 404, 'The bill cannot be read right now. Try again later, or type it.'],
    [503, { message: 'no key' }, 502, 'The bill cannot be read right now. Try again later, or type it.'],
  ])('says what is wrong at %i (negative)', async (status, body, shown, message) => {
    expect(await scanBill(page(), answers(status, body), new FormData())).toEqual({ status: shown, body: { message } });
  });
  it('needs the internet (negative)', async () => {
    const send = answers(200, {});
    expect(await scanBill(page(false), send, new FormData())).toEqual({ status: 502, body: { message: expect.stringContaining('This needs internet') } });
    expect(send).not.toHaveBeenCalled();
  });
});
