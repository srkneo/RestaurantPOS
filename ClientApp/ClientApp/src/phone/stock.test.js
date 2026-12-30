import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import { thousandths } from './stock.js';
import server from './server-stock.json';

describe('OFFA15 quantities', () => {
  it('are whole thousandths, half away from zero as on the server', () => {
    expect([1.0005, 0.0005, 2.0004, 0, -1.0005, 1e-7, 0.3, '1.5', 'x', undefined].map(thousandths)).toEqual([1001, 1, 2000, 0, -1001, 0, 300, 1500, NaN, NaN]);
  });
});

describe.skipIf(!hasSqlite)('OFFA15 stock and recipes', () => {
  it("gives the server's answer to every step of two days and in the reports, wrong entries too", async () => {
    sameAsServer(await emptyShop('2026-12-28T05:45:00Z'), server.steps);
  });

  async function withMilk() {
    const shop = await openShop();
    const milk = shop.good('POST', '/api/stock', { name: 'Milk', unit: 'l', quantity: 1 });
    shop.good('PUT', `/api/menu/${shop.chai.id}/recipe`, { lines: [{ stockItemId: milk.id, quantity: 0.15 }] });
    return { ...shop, left: () => shop.good('GET', '/api/stock')[0].quantity, chais: (quantity = 1) => [{ menuItemId: shop.chai.id, quantity }] };
  }

  it('a sale is never stopped by stock, a cancelled order takes nothing, and with the kitchen screen the dish counts when it is handed over', async () => {
    const shop = await withMilk();
    const gone = shop.order(shop.chais(2));
    shop.good('POST', `/api/orders/${gone.orderId}/cancel`, { reason: 'Left', version: gone.version });
    expect(shop.left()).toBe(1);
    expect(shop.payAll(shop.bill({}, shop.chais(10))).status).toBe(200);
    expect(shop.left()).toBe(-0.5);
    shop.good('PUT', '/api/phone/kitchen', { on: true });
    const bill = shop.payAll(shop.bill({}, shop.chais())).body;
    expect(shop.left()).toBe(-0.5);
    shop.good('PUT', `/api/orders/${bill.orderId}/status`, { status: 'Completed' });
    expect(shop.left()).toBe(-0.65);
    expect(shop.errors).toEqual([]);
  });

  it('comes along to a new phone, and a shop that already sells gets it', async () => {
    const shop = await withMilk();
    const moved = createEngine(await carryOver(shop.db, 'move'), { clock: () => shop.clock.now });
    expect(moved.handle({ url: `/api/menu/${shop.chai.id}/recipe` }).body).toHaveLength(1);
    ['stock_item', 'stock_move', 'recipe_line', 'stock_link'].forEach((t) => shop.db.run(`DROP TABLE ${t}`));
    const again = createEngine(shop.db, { clock: () => shop.clock.now });
    expect(again.handle({ url: '/api/stock' })).toEqual({ status: 200, body: [] });
    expect(again.handle({ url: '/api/stock/report' }).body).toMatchObject({ items: [], stockValue: 0 });
  });
});
