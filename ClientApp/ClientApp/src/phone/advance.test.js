import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { save } from './store.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-advance.json';

const HOUR = 3600000;
const tables = (shop) => shop.good('PUT', '/api/admin/settings', { ...shop.good('GET', '/api/admin/settings'), dineInEnabled: true, defaultOrderType: 'DineIn' });

describe.skipIf(!hasSqlite)('OFFA16b advance orders and bookings', () => {
  it("gives the server's answer to every step and in the reports, wrong entries too", async () => {
    const shop = await emptyShop('2026-12-29T05:55:00Z');
    tables(shop);
    sameAsServer(shop, server.steps);
  });

  async function booked(more) {
    const shop = await openShop();
    save(shop.db, 'set-up', { type: 'cafe' });
    shop.good('PUT', '/api/advance-orders/settings', { advanceOrdersEnabled: true, advanceLeadMinutes: 60 });
    const later = (hours) => new Date(shop.clock.now.getTime() + hours * HOUR).toISOString();
    const book = (hours, item, extra) => shop.good('POST', '/api/advance-orders', { orderType: 'Takeaway', customerName: 'Asha', customerPhone: '9825012345', scheduledFor: later(hours), items: [{ menuItemId: item.id, quantity: 1 }], ...extra });
    const wait = (hours) => { shop.clock.now = new Date(shop.clock.now.getTime() + hours * HOUR); return shop.engine.tick(); };
    return { ...shop, book, wait, ...more };
  }
  const list = (shop) => shop.good('GET', '/api/advance-orders?from=2026-12-28');

  it('become an order by themselves an hour before, once, also while the app is locked', async () => {
    const shop = await booked();
    shop.book(5, shop.chai);
    expect(shop.wait(3.9)).toEqual([]);
    save(shop.db, 'pin', { salt: 'x', proof: 'y' });
    expect(shop.wait(0.2)).toEqual([{ token: 1, name: 'Asha', due: expect.any(String) }]);
    expect(shop.wait(1)).toEqual([]);
    expect(shop.errors).toEqual([]);
  });

  it('a dish that is sold out waits with the reason and goes when it is back; a moved phone makes nothing (negative)', async () => {
    const shop = await booked();
    shop.book(2, shop.chai);
    const available = (isAvailable) => shop.good('PUT', `/api/admin/menu/items/${shop.chai.id}/availability`, { isAvailable });
    available(false);
    expect(shop.wait(1.5)).toEqual([]);
    expect(list(shop)[0]).toMatchObject({ status: 'Booked', releaseProblem: 'Masala Chai is sold out.', tokenNumber: null });
    available(true);
    shop.good('POST', '/api/phone/moved');
    expect(shop.wait(0.1)).toEqual([]);
    shop.good('DELETE', '/api/phone/moved');
    expect(shop.wait(0.1)).toHaveLength(1);
    expect(list(shop)[0]).toMatchObject({ status: 'Released', releaseProblem: null, tokenNumber: 1 });
  });

  it('come along to a new phone, and a shop that already sells gets them', async () => {
    const shop = await booked();
    shop.book(5, shop.chai, { advanceMethod: 'Cash', advanceAmount: 10 });
    const moved = createEngine(await carryOver(shop.db, 'move'), { clock: () => shop.clock.now });
    expect(moved.handle({ url: '/api/advance-orders?from=2026-12-28' }).body[0].advancePaid).toBe(10);
    ['advance_order', 'advance_payment', 'reservation'].forEach((t) => shop.db.run(`DROP TABLE ${t}`));
    const again = createEngine(shop.db, { clock: () => shop.clock.now });
    expect([again.handle({ url: '/api/advance-orders' }).body, again.handle({ url: '/api/reservations' }).body, again.tick()]).toEqual([[], [], []]);
  });
});
