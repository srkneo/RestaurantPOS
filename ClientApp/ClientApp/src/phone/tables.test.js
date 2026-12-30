import { describe, expect, it } from 'vitest';
import { hasSqlite, openTestDb } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-tables.json';

const withTables = (shop, more) => shop.good('PUT', '/api/admin/settings', { ...shop.good('GET', '/api/admin/settings'), dineInEnabled: true, ...more });

describe.skipIf(!hasSqlite)('OFFA16a tables and delivery', () => {
  it("gives the server's answer to every step of a day and in the reports, wrong entries too", async () => {
    const shop = await emptyShop('2026-12-29T05:45:00Z');
    withTables(shop, { defaultOrderType: 'DineIn', quickAmountsKg: null });
    sameAsServer(shop, server.steps);
  });

  const table = (shop, n = 0) => shop.good('GET', '/api/tables')[n];
  const seat = (shop, n = 0, quantity = 1) => shop.good('POST', '/api/orders', { orderType: 'DineIn', table: table(shop, n).id, items: [{ menuItemId: shop.chai.id, quantity }] });
  async function cafe() {
    const shop = await openShop();
    withTables(shop);
    ['1', '2'].forEach((tableNumber, sortOrder) => shop.good('POST', '/api/admin/tables', { tableNumber, sortOrder }));
    return shop;
  }

  it('a quick counter has no tables until the owner turns Dine-in on, and gets its old way back', async () => {
    const shop = await openShop();
    const can = () => shop.good('GET', '/api/me/capabilities').capabilities;
    expect([can().includes('simple-counter'), can().includes('tables'), shop.call('GET', '/api/tables').status, shop.good('GET', '/api/store/settings').simpleCounter]).toEqual([true, false, 403, true]);
    withTables(shop);
    expect([can().includes('simple-counter'), can().includes('tables'), shop.good('GET', '/api/tables'), shop.good('GET', '/api/store/settings').simpleCounter]).toEqual([false, true, [], false]);
    withTables(shop, { dineInEnabled: false });
    expect(shop.call('GET', '/api/tables').status).toBe(403);
    expect(shop.bill().orderLabel).toBe('Takeaway');
  });

  it('with the kitchen screen a paid table is Paid with its order until the guests left, and the stock is taken once', async () => {
    const shop = await cafe();
    shop.good('PUT', '/api/phone/kitchen', { on: true });
    const milk = shop.good('POST', '/api/stock', { name: 'Milk', unit: 'l', quantity: 5 });
    shop.good('PUT', `/api/menu/${shop.chai.id}/recipe`, { lines: [{ stockItemId: milk.id, quantity: 1 }] });
    const { orderId } = seat(shop, 0, 2);
    shop.payAll(shop.good('POST', `/api/orders/${orderId}/bill`, {}));
    expect(table(shop)).toMatchObject({ status: 'Paid', orderId });
    expect(shop.good('GET', '/api/phone/kitchen').orders[0].table).toBe('1');
    shop.good('POST', `/api/tables/${table(shop).id}/clear`);
    expect(table(shop)).toMatchObject({ status: 'Free', orderId: null });
    expect(shop.good('GET', `/api/orders/${orderId}`).status).toBe('Completed');
    expect(shop.good('GET', '/api/stock')[0].quantity).toBe(3);
    const next = seat(shop);
    const bill = shop.payAll(shop.good('POST', `/api/orders/${next.orderId}/bill`, {})).body;
    shop.good('PUT', `/api/orders/${bill.orderId}/status`, { status: 'Served' });
    expect(shop.good('GET', `/api/orders/${bill.orderId}`).status).toBe('Completed');
  });

  it('an order of yesterday does not hold a table, and the bill keeps the name of the table', async () => {
    const shop = await cafe();
    const { orderId } = seat(shop);
    const bill = shop.good('POST', `/api/orders/${orderId}/bill`, {});
    shop.clock.now = new Date(shop.clock.now.getTime() + 86400000);
    expect(table(shop).status).toBe('Free');
    shop.good('PUT', `/api/admin/tables/${table(shop).id}`, { tableNumber: 'Window' });
    expect(shop.good('GET', `/api/bills/${bill.id}`).orderLabel).toBe('Table 1');
    expect(shop.errors).toEqual([]);
  });

  it('comes along to a new phone, and a shop that already sells gets it', async () => {
    const shop = await cafe();
    const { orderId } = seat(shop);
    const moved = createEngine(await carryOver(shop.db, 'move'), { clock: () => shop.clock.now });
    expect(moved.handle({ url: '/api/tables' }).body[0]).toMatchObject({ status: 'Occupied', orderId });
    const old = await openShop();
    const before = old.bill();
    old.db.run('DROP INDEX ix_orders_table');
    ['table_id', 'freed_at', 'done_at', 'called_at', 'address', 'guests'].forEach((c) => old.db.run(`ALTER TABLE orders DROP COLUMN ${c}`));
    ['address', 'guests', 'waiter'].forEach((c) => old.db.run(`ALTER TABLE bill DROP COLUMN ${c}`));
    old.db.run('DROP TABLE dining_table');
    const again = createEngine(old.db, { clock: () => old.clock.now });
    expect(again.handle({ url: `/api/bills/${before.id}` }).body).toEqual(before);
    expect(again.handle({ url: '/api/admin/tables' }).body).toEqual([]);
  });

  it('a restaurant starts with tables, a tea stall without (negative)', async () => {
    const start = async (type) => {
      const engine = createEngine(await openTestDb());
      expect(engine.handle({ method: 'POST', url: '/api/phone/setup', body: { name: 'A', type, mobile: '9825012345', salt: 'ab'.repeat(16), proof: 'cd'.repeat(16) } }).status).toBe(201);
      const { status, body } = engine.handle({ url: '/api/tables' });
      return [status, body.length, engine.handle({ url: '/api/store/settings' }).body.defaultOrderType, engine.handle({ url: '/api/admin/settings/outlet-type' }).body.name];
    };
    expect(await start('restaurant')).toEqual([200, 6, 'DineIn', 'Restaurant']);
    expect(await start('cafe')).toEqual([200, 4, 'Takeaway', 'Cafe']);
    expect(await start('tea-stall')).toEqual([403, undefined, 'Takeaway', 'Tea and coffee stall']);
  });
});
