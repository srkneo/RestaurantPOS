import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-analysis.json';

describe.skipIf(!hasSqlite)('OFFA18 analysis, menus and the review link', () => {
  it("gives the server's answer to every step, wrong entries too", async () => {
    const shop = await emptyShop('2026-12-28T06:05:00Z');
    sameAsServer(shop, server.steps);
  });

  it('a day without a sale has no share, no change and no error (negative)', async () => {
    const shop = await openShop();
    const a = shop.good('GET', '/api/reports/analysis');
    expect([a.totals.sales, a.totals.averageBill, a.categories, a.payments, a.topItems, a.changePercent]).toEqual([0, 0, [], [], [], { sales: null, bills: null }]);
    expect([a.series.length, a.hours.length, a.dayOfWeek.length]).toEqual([1, 24, 7]);
  });

  it('two years with 20,000 bills are quick, and the parts add up to the whole', async () => {
    const shop = await openShop();
    shop.payAll(shop.bill({}, [{ menuItemId: shop.chai.id, quantity: 1 }]));
    const [order, line, bill, sold, paid] = ['orders', 'order_item', 'bill', 'bill_line', 'payment'].map((t) => shop.db.all(`SELECT * FROM ${t}`)[0]);
    const add = (table, row) => shop.db.run(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row));
    shop.db.tx(() => {
      for (let n = 2; n <= 20000; n += 1) {
        const at = new Date(Date.parse('2025-01-01T03:00:00Z') + n * 3000000).toISOString();
        add('orders', { ...order, id: n, client_id: null });
        add('order_item', { ...line, id: n, order_id: n });
        add('bill', { ...bill, id: n, order_id: n, number: `X/${n}`, date: at.slice(0, 10), issued_at: at });
        add('bill_line', { ...sold, id: n, bill_id: n });
        add('payment', { ...paid, id: n, bill_id: n });
      }
    });
    const began = Date.now();
    const a = shop.good('GET', '/api/reports/analysis?from=2025-01-01&to=2026-12-31');
    expect(Date.now() - began).toBeLessThan(5000);
    expect(a.groupBy).toBe('month');
    const all = (list) => Math.round(list.reduce((sum, x) => sum + x.sales, 0) * 100) / 100;
    expect([a.series, a.hours].map(all)).toEqual([a.totals.sales, a.totals.sales]);
    expect(a.weekdayWeekend.weekday.bills + a.weekdayWeekend.weekend.bills).toBe(20000);
  }, 60000);

  it('the POS gets only the dishes of a menu, and the review link goes on the bill', async () => {
    const shop = await openShop({ qr: (text) => text });
    const [first] = shop.good('GET', '/api/admin/menu/categories');
    const card = shop.good('POST', '/api/admin/menus', { name: 'Morning', sortOrder: 1, isActive: true, categoryIds: [first.id] });
    const all = shop.good('GET', '/api/menuitems');
    expect(shop.good('GET', `/api/menuitems?menuId=${card.id}`)).toEqual(all.filter((i) => i.categoryId === first.id));
    expect(shop.call('GET', '/api/review-qr.svg').status).toBe(404);
    shop.good('PUT', '/api/admin/review-link', { reviewUrl: 'https://g.page/r/abc' });
    expect(shop.good('GET', '/api/review-qr.svg').svg).toContain('https://g.page/r/abc');
    expect(shop.good('GET', '/api/print-settings').reviewReady).toBe(true);
    expect(shop.good('GET', `/api/bills/${shop.bill().id}/qr-texts`).review).toBe('https://g.page/r/abc');
  });

  it('a shop that already sells gets the table for menus', async () => {
    const shop = await openShop();
    shop.db.run('DROP TABLE menu_card');
    expect(createEngine(shop.db, { clock: () => shop.clock.now }).handle({ url: '/api/menus' }).body).toEqual({ menus: [], defaultMenuId: null });
  });
});
