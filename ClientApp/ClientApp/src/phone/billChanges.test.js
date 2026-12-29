import { describe, expect, it } from 'vitest';
import { hasSqlite, openTestDb } from './testDb.js';
import { createEngine } from './engine.js';
import { openShop } from './testShop.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-bills.json';

describe.skipIf(!hasSqlite)('OFFA5c changes on a bill', () => {
  it('gives the server\'s answer to more dishes, dishes on the house, a shared bill and a payment put right, wrong entries too', async () => {
    sameAsServer(await emptyShop('2026-12-29T01:45:00Z'), server.steps);
  });

  it('a shop that already sells gets the new columns, and its old bills stay as they were', async () => {
    const shop = await openShop();
    const bill = shop.payAll(shop.bill()).body;
    const old = ['orders.free_reason', 'order_item.free', 'bill.free_value', 'bill.free_reason', 'bill_line.free'].map((x) => x.split('.'));
    old.forEach(([table, column]) => shop.db.run(`ALTER TABLE ${table} DROP COLUMN ${column}`));
    const again = createEngine(shop.db, { clock: () => shop.clock.now });
    expect(again.handle({ method: 'GET', url: `/api/bills/${bill.id}` }).body).toEqual(bill);
    createEngine(shop.db); // a second start adds nothing twice
    old.forEach(([table, column]) => expect(shop.db.all(`PRAGMA table_info(${table})`).filter((c) => c.name === column)).toHaveLength(1));
  });

  it('a new phone and an updated phone have the same tables', async () => {
    const db = await openTestDb();
    createEngine(db);
    const names = db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['orders', 'bill', 'due', 'customer']));
    expect(db.all('PRAGMA table_info(order_item)').find((c) => c.name === 'free')).toMatchObject({ notnull: 1, dflt_value: '0' });
  });

  it('a payment of yesterday stays as it is, and a mistake half way changes nothing (negative)', async () => {
    const shop = await openShop();
    const paid = shop.payAll(shop.bill()).body;
    shop.clock.now = new Date('2026-12-29T10:00:00Z');
    const fix = shop.call('POST', `/api/bills/${paid.id}/payments/${paid.payments[0].id}/method`, { method: 'Upi', version: paid.version });
    expect([fix.status, fix.body.message]).toEqual([400, 'Only a payment of today can be changed. The day of this payment is closed.']);
    const bill = shop.bill();
    const order = shop.good('GET', `/api/orders/${bill.orderId}`);
    const beer = shop.dish('Beer', 180, { taxRate: 0, outsideGst: true });
    expect(shop.call('POST', `/api/orders/${order.id}/add-items`, { version: order.version, items: [{ menuItemId: beer.id, quantity: 1 }] }).status).toBe(400);
    expect(shop.good('GET', `/api/orders/${order.id}`)).toEqual(order);
    expect(shop.good('GET', `/api/bills/${bill.id}`)).toEqual(bill);
    expect(shop.errors).toEqual([]);
  });
});
