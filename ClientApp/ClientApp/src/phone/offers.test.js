import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-offers.json';

const coupon = (more) => ({ code: 'DIWALI', kind: 'Percent', value: 10, minBill: null, maxDiscount: null, validFrom: null, validTo: null, maxUses: null, active: true, ...more });

describe.skipIf(!hasSqlite)('OFFA14c buy one get one, coupons and groups', () => {
  it("gives the server's answer to every step and in the reports, wrong entries too", async () => {
    sameAsServer(await emptyShop('2026-12-29T04:36:00Z'), server.steps);
  });

  it('a payment that fails takes no use of the coupon, and a bill that is refused takes no number (negative)', async () => {
    const shop = await openShop();
    const c = shop.good('POST', '/api/offers/coupons', coupon({ maxUses: 1 }));
    const used = () => shop.good('GET', '/api/offers/coupons')[0].usedCount;
    const bill = shop.bill({ couponCode: 'DIWALI' });
    expect(shop.payAll(bill, { amount: bill.total + 5 }).status).toBe(400);
    expect(used()).toBe(0);
    const half = shop.payAll(bill, { amount: 10, tendered: null }).body;
    expect(used()).toBe(0);
    shop.payAll(half, { tendered: null });
    expect(used()).toBe(1);
    expect(shop.call('POST', `/api/orders/${shop.order().orderId}/bill`, { couponCode: 'DIWALI' }).status).toBe(400);
    expect(shop.bill().invoiceNumber).toMatch(/2$/);
    expect(shop.good('PUT', `/api/offers/coupons/${c.id}`, coupon({ active: false })).active).toBe(false);
    expect(shop.call('POST', '/api/offers/coupons', coupon({ code: 'X31', validTo: '31-12-2026' })).status).toBe(400);
  });

  it('coupons, groups and marked dishes come along to a new phone, and an updated shop keeps its bills', async () => {
    const shop = await openShop();
    shop.good('POST', '/api/offers/coupons', coupon());
    shop.good('PUT', `/api/admin/menu/items/${shop.chai.id}`, { ...shop.chai, buyOneGetOne: true });
    const bill = shop.bill({}, [{ menuItemId: shop.chai.id, quantity: 2 }]);
    expect(bill).toMatchObject({ itemsTotal: 40, buyOneGetOneValue: 20, total: 20 });
    const moved = createEngine(await carryOver(shop.db, 'move'), { clock: () => shop.clock.now });
    expect(moved.handle({ url: '/api/offers/coupons' }).body).toHaveLength(1);
    expect(moved.handle({ url: `/api/bills/${bill.id}` }).body).toEqual(bill);

    const old = await openShop();
    const before = old.bill();
    ['bogo', 'bogo_value', 'coupon_counted', 'off_category', 'coupon_id', 'off_category_name', 'off_reason', 'coupon_code', 'group_name', 'off_category_percent', 'group_percent']
      .forEach((c) => old.db.run(`ALTER TABLE bill DROP COLUMN ${c}`));
    old.db.run('ALTER TABLE bill_line DROP COLUMN offer');
    old.db.run('ALTER TABLE item DROP COLUMN bogo');
    ['coupon', 'guest_group'].forEach((t) => old.db.run(`DROP TABLE ${t}`));
    const again = createEngine(old.db, { clock: () => old.clock.now });
    expect(again.handle({ url: `/api/bills/${before.id}` }).body).toEqual(before);
    expect(again.handle({ url: '/api/offers/coupons' }).body).toEqual([]);
  });
});
