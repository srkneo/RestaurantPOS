import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-guests.json';

async function withGuest(settings = {}) {
  const shop = await openShop();
  shop.good('PUT', '/api/customers/settings', { enabled: true, rupeesPerPoint: 10, pointValue: 1, ...settings });
  const guest = shop.good('POST', '/api/customers', { name: 'Asha', phone: '9825012345', consent: true });
  const sell = (more) => shop.good('POST', `/api/orders/${shop.order(undefined, { customerPhone: '98250 12345', ...more }).orderId}/bill`, {});
  const now = () => shop.good('GET', '/api/customers/by-phone?phone=9825012345');
  return { ...shop, guest, sell, now };
}

describe.skipIf(!hasSqlite)('OFFA14b guests and loyalty points', () => {
  it("gives the server's answer to every step, wrong entries too", async () => {
    sameAsServer(await emptyShop('2026-12-28T04:33:00Z'), server.steps);
  });

  it('a payment that is refused takes no points (negative)', async () => {
    const shop = await withGuest();
    shop.payAll(shop.sell());
    const bill = shop.sell();
    const before = shop.now();
    expect(before.points).toBeGreaterThan(0);
    expect(shop.call('POST', `/api/bills/${bill.id}/payments`, { method: 'Points', amount: 2, version: 99 }).status).toBe(409);
    expect(shop.call('POST', `/api/bills/${bill.id}/payments`, { method: 'Points', amount: before.points + 1, version: bill.version }).status).toBe(400);
    expect(shop.now()).toEqual(before);
    expect(shop.good('GET', `/api/bills/${bill.id}`)).toEqual(bill);
  });

  it('points that were spent already do not go below 0 when the first bill is voided', async () => {
    const shop = await withGuest({ rupeesPerPoint: 1 });
    const first = shop.payAll(shop.sell()).body;
    const { points } = shop.now();
    const second = shop.sell();
    shop.call('POST', `/api/bills/${second.id}/payments`, { method: 'Points', amount: second.total - 1, version: second.version });
    shop.good('POST', `/api/bills/${first.id}/void`, { reason: 'Wrong', version: first.version });
    expect(points).toBe(first.total);
    expect(shop.now().points).toBe(0);
  });

  it('a bill without a guest, and a shop without points, work as before', async () => {
    const shop = await withGuest({ enabled: false });
    expect(shop.payAll(shop.sell()).body).toMatchObject({ status: 'Paid', pointsEarned: null, pointsBalance: null });
    expect(shop.now()).toMatchObject({ points: 0, visits: 0 });
    expect(shop.payAll(shop.bill()).status).toBe(200);
  });

  it('guests and points come along to a new phone, and an updated shop keeps its guests', async () => {
    const shop = await withGuest();
    shop.payAll(shop.sell());
    const moved = createEngine(await carryOver(shop.db, 'move'), { clock: () => shop.clock.now });
    expect(moved.handle({ url: '/api/customers' }).body).toEqual(shop.good('GET', '/api/customers'));

    ['points', 'visits', 'spent', 'no_messages', 'favourite', 'group_id', 'birthday_day', 'birthday_month', 'anniversary_day', 'anniversary_month', 'last_visit', 'email']
      .forEach((c) => shop.db.run(`ALTER TABLE customer DROP COLUMN ${c}`));
    shop.db.run('DROP TABLE point_move');
    const again = createEngine(shop.db, { clock: () => shop.clock.now });
    expect(again.handle({ url: '/api/customers' }).body).toEqual([{ ...shop.guest, points: 0, visits: 0, spent: 0, lastVisitAt: null }]);
  });
});
