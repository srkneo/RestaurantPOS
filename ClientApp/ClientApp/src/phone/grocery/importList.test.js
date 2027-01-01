import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { hasSqlite } from '../testDb.js';
import { openShop } from '../testShop.js';
import { askBarcode } from '../online.js';
import { inflate, readSheet } from './sheetFile.js';
import STARTER from './starterList.json';

const base64 = (text) => Buffer.from(text).toString('base64');

describe('OFFA19d files of products', () => {
  it('has the starter products of the server', () => {
    const source = fs.readFileSync(path.resolve(process.cwd(), '../../Modules/Retail/RetailStarterCatalog.cs'), 'utf8');
    const items = [...source.matchAll(/^\s+new\("([a-z]+)", "([^"]+)", "([^"]+)", (null|"[^"]*"), "(\w+)", (null|"\d+"), ([\d.]+)m, ([\d.]+)m\),?/gm)]
      .map(([, group, name, local, brand, unit, hsn, gst, mrp]) => [group, name, local, JSON.parse(brand), unit, JSON.parse(hsn), Number(gst), Number(mrp)]);
    expect(items.length).toBeGreaterThan(250);
    expect(STARTER.items).toEqual(items);
    expect(Object.entries(STARTER.groups)).toEqual([...source.matchAll(/^\s+new\("([a-z]+)", "([^"]+)"\),/gm)].map(([, key, name]) => [key, name]));
  });
  it.each([['short', 'abc'], ['long and repeated', 'Tata Salt 1 kg,28\n'.repeat(9000)], ['without a pattern', Array.from({ length: 70000 }, (_, i) => String.fromCharCode(32 + ((i * i * 7919 + i * 31) % 95))).join('')]])('unpacks a %s part like Excel packs it, packed in every way', (_, text) => {
    [{}, { level: 0 }, { level: 9 }, { strategy: zlib.constants.Z_FIXED }].forEach((how) => {
      const packed = new Uint8Array(zlib.deflateRawSync(Buffer.from(text), how));
      expect(Buffer.from(inflate(packed, 10)).toString() === text).toBe(true);
    });
  });
  it('stops at a broken part (negative)', () => {
    const packed = new Uint8Array(zlib.deflateRawSync(Buffer.from('Salt'.repeat(500))));
    expect(() => inflate(packed.subarray(0, 8), 10)).toThrow(RangeError);
    expect(() => inflate(new Uint8Array([7, 0, 0]), 10)).toThrow(RangeError);
    expect(() => readSheet(base64('x'.repeat(5 * 1024 * 1024 + 1)), 10)).toThrow('The file can be at most 5 MB.');
  });
});

describe.skipIf(!hasSqlite)('OFFA19d many products at once', () => {
  const shop = () => openShop({ type: 'grocery' });
  it('takes 5000 products in one go and no more (negative)', async () => {
    const s = await shop();
    const list = (n) => ({ file: base64(`Name,MRP,Stock\n${Array.from({ length: n }, (_, i) => `Product ${i},${i + 1},2`).join('\n')}`) });
    expect(s.call('POST', '/api/retail/products/import?save=true', list(5001))).toMatchObject({ status: 400, body: { message: 'Import at most 5000 products at a time. Split the file and import it in parts.' } });
    expect(s.good('POST', '/api/retail/products/import?save=true', list(5000))).toMatchObject({ saved: true, new: 5000, withStock: 5000 });
    expect(s.good('GET', '/api/retail/products?q=Product 4999')).toMatchObject([{ mrp: 5000, sellingPrice: 5000 }]);
    expect(s.good('POST', '/api/retail/products/import?save=true', list(5000))).toMatchObject({ new: 0, skipped: 5000 });
  });
  it('changes prices with the filled price sheet, all rows or none (negative)', async () => {
    const s = await shop();
    s.good('POST', '/api/retail/starter/import', { groups: ['baby'] });
    const { text } = s.call('GET', '/api/retail/products/price-sheet.csv?waiting=true').body;
    const filled = text.replace(/,no$/gm, ',yes');
    const count = filled.trim().split('\n').length - 1;
    const broken = filled.replace(/,yes/, ',perhaps');
    expect(s.call('POST', '/api/retail/products/price-sheet', { csv: broken })).toMatchObject({ status: 400, body: { message: 'Nothing was changed. Fix these rows and upload the sheet again.', rows: ['Row 2: On sale must be yes or no.'], more: 0 } });
    expect(s.good('GET', '/api/retail/products')).toEqual([]);
    expect(s.good('POST', '/api/retail/products/price-sheet', { csv: filled })).toEqual({ updated: count, onSale: count });
    expect(s.good('POST', '/api/retail/products/price-sheet', { csv: filled })).toEqual({ updated: 0, onSale: count });
    expect(s.good('GET', '/api/retail/products')).toHaveLength(count);
  });
});

describe('OFFA19d the name behind a barcode', () => {
  const page = (onLine) => ({ navigator: { onLine }, crypto, localStorage: { getItem: () => null, setItem: () => {} } });
  it('asks our server for one barcode, and says when there is no internet (negative)', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ name: 'Tata Salt 1 kg' })));
    expect(await askBarcode(page(true), send, '8901234567890')).toEqual({ status: 200, body: { name: 'Tata Salt 1 kg' } });
    expect(send.mock.calls[0]).toEqual([expect.stringMatching(/^https:\/\/vyompos\.in\/api\/offline-app\/barcode\/8901234567890\?phone=[0-9a-f]{32}$/)]);
    const none = { status: 503, body: { message: expect.stringContaining('This needs internet') } };
    expect(await askBarcode(page(false), send, '1')).toEqual(none);
    expect(await askBarcode(page(true), async () => { throw new TypeError('no'); }, '1')).toEqual(none);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
