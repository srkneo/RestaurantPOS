import { beforeEach, describe as group, expect, it } from 'vitest';
import { exportAll, importAll, lookInto } from './backup.js';
import { createEngine } from './engine.js';
import { hasSqlite, openTestDb } from './testDb.js';
import { openShop } from './testShop.js';

const describe = group.skipIf(!hasSqlite);

const NOW = new Date('2026-12-28T11:00:00Z');
let old;
let fresh;
beforeEach(async () => {
  old = await openShop();
  old.payAll(old.bill());
  old.bill({ discountPercent: 10 });
  const db = await openTestDb();
  const engine = createEngine(db, { clock: () => NOW });
  fresh = { db, call: (method, url, body) => engine.handle({ method, url, body }), get: (url) => engine.handle({ url }).body };
});
const sell = (phone) => phone.call('POST', '/api/orders', { orderType: 'Takeaway', items: [{ menuItemId: old.chai.id, quantity: 1 }] });
const nextNumber = (phone) => phone.call('POST', `/api/orders/${sell(phone).body.orderId}/bill`, {}).body.invoiceNumber;

describe('move to a new phone', () => {
  it('brings everything over, and the bill numbers go on', () => {
    const file = exportAll(old.db, NOW, 'move');
    expect(lookInto(file)).toEqual({ schema: 1, kind: 'move', madeAt: NOW.toISOString(), shop: 'Phone Chai', items: 2, bills: 2, lastBill: 'INV/26-27/000002', lastBillAt: '2026-12-28T10:00:00.000Z' });
    importAll(fresh.db, file, NOW);
    ['/api/admin/menu/items', '/api/admin/menu/categories', '/api/orders', '/api/bills', '/api/bills/1', '/api/bills/2', '/api/admin/store', '/api/admin/billing-settings']
      .forEach((url) => expect(fresh.get(url), url).toEqual(old.good('GET', url)));
    expect(nextNumber(fresh)).toBe('INV/26-27/000003');
    expect(sell(fresh).body.tokenNumber).toBe(4);
  });

  it('stops selling on the old phone, where the old bills can still be read', () => {
    const { orderId } = old.order();
    exportAll(old.db, NOW, 'move');
    [sell(old), old.call('POST', `/api/orders/${orderId}/bill`, {}), old.call('POST', '/api/bills/2/payments', {}), old.call('POST', '/api/bills/2/void', {})]
      .forEach((answer) => expect(answer).toMatchObject({ status: 409, body: { code: 'moved' } }));
    expect(old.good('GET', '/api/bills')).toHaveLength(2);
    expect(() => exportAll(old.db, NOW, 'move')).toThrow('moved to another phone');
  });
});

describe('backup of a lost phone', () => {
  it('goes on with a new series, so no bill number is given twice', () => {
    const file = exportAll(old.db, NOW);
    expect(nextNumber(old)).toBe('INV/26-27/000003');
    importAll(fresh.db, file, NOW);
    expect(nextNumber(fresh)).toBe('INVB/26-27/00001');
    expect(nextNumber(fresh)).toBe('INVB/26-27/00002');
  });

  it('gives the next letter when it happens again, and keeps the series when nothing was sold yet', async () => {
    importAll(fresh.db, exportAll(old.db, NOW), NOW);
    const third = await openShop();
    importAll(third.db, exportAll(fresh.db, NOW), NOW);
    expect(nextNumber(third)).toBe('INVC/26-27/00001');
    const [unused, fourth] = [await openShop(), await openShop()];
    importAll(fourth.db, exportAll(unused.db, NOW), NOW);
    expect(nextNumber(fourth)).toBe('INV/26-27/000001');
  });
});

describe('a file that is not right', () => {
  it.each([
    ['cut off', (f) => f.slice(0, 200), 'cannot be read'], ['something else', () => '{"app":"Other"}', 'not a file of AllInOne POS Offline'], ['null', () => 'null', 'not a file of'],
    ['changed', (f) => f.replace('Vada Pav', 'Vada Pow'), 'damaged'], ['from a newer app', (f) => f.replace('"schema":1', '"schema":2'), 'newer version'],
  ])('%s is refused and changes nothing', (_, spoil, want) => {
    const file = spoil(exportAll(old.db, NOW));
    expect(() => importAll(fresh.db, file, NOW)).toThrow(want);
    expect(fresh.get('/api/admin/menu/items')).toEqual([]);
  });

  it('is never put over a phone that has bills of its own', async () => {
    const other = await openShop();
    other.bill();
    expect(() => importAll(other.db, exportAll(old.db, NOW), NOW)).toThrow('already has bills of its own');
    expect(other.good('GET', '/api/bills')).toHaveLength(1);
  });

  it('takes no table or column that the app does not have', () => {
    const file = JSON.parse(exportAll(old.db, NOW));
    const tables = JSON.parse(file.tables);
    expect(tables.item.columns).toEqual(['id', 'name', 'price', 'category_id', 'description', 'veg', 'available', 'rate', 'sort', 'favorite', 'code', 'outside_gst', 'deleted']);
    expect(Object.keys(tables)).toHaveLength(9);
  });
});
