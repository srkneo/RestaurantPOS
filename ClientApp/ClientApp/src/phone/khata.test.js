import { describe, expect, it } from 'vitest';
import { save } from './store.js';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-khata.json';

describe.skipIf(!hasSqlite)('OFFA5b khata: pay later', () => {
  it('gives the server\'s answer to every step of a day with bills on due, wrong entries too', async () => {
    const shop = await emptyShop('2026-12-29T01:37:00Z');
    save(shop.db, 'dues', { dueEnabled: false });
    sameAsServer(shop, server.steps);
  });

  const asha = (shop) => shop.good('POST', '/api/customers', { name: 'Asha', phone: '98765 43210', consent: true });
  const later = (shop, guest, bill) => shop.good('POST', `/api/bills/${bill.id}/due`, { customerId: guest.id, version: bill.version });

  it('is on from the start, and money taken days later is in the drawer and the report of that day', async () => {
    const shop = await openShop({ at: '2026-12-28T10:00:00Z' });
    const bill = later(shop, asha(shop), shop.bill());
    expect(bill).toMatchObject({ status: 'Unpaid', amountDue: 55 });
    expect(shop.good('GET', `/api/orders/${bill.orderId}`).status).toBe('Completed');
    expect(shop.good('GET', '/api/reports/day')).toMatchObject({ billCount: 1, total: 55, unpaidCount: 1, amountDue: 55, dueGiven: 55, dueCollected: 0 });

    shop.clock.now = new Date('2027-01-05T10:00:00Z');
    shop.good('POST', '/api/shifts/open', { openingCash: 10 });
    const part = shop.good('POST', `/api/bills/${bill.id}/payments`, { method: 'Cash', amount: 25, version: bill.version });
    expect(shop.good('GET', '/api/dues')).toMatchObject([{ name: 'Asha', bills: 1, total: 30, oldestAt: '2026-12-28T10:00:00.000Z' }]);
    shop.clock.now = new Date('2027-01-05T23:00:00Z'); // half past four in the morning: the next business day
    shop.payAll(part);
    expect(shop.good('GET', '/api/shifts/current').shift.expectedCash).toBe(65);
    expect(shop.good('GET', '/api/reports/day?date=2027-01-05')).toMatchObject({ billCount: 0, dueGiven: 0, dueCollected: 25 });
    expect(shop.good('GET', '/api/reports/day?date=2027-01-06').dueCollected).toBe(30);
    expect(shop.good('GET', '/api/reports/day?date=2026-12-28')).toMatchObject({ unpaidCount: 0, amountDue: 0, dueGiven: 55, dueCollected: 0 });
    expect(shop.good('GET', '/api/dues')).toEqual([]);
  });

  it('refuses on a shop that moved, and a half finished step leaves nothing behind (negative)', async () => {
    const shop = await openShop();
    const guest = asha(shop);
    const bill = shop.bill();
    [undefined, null, 'x', {}].forEach((customerId) => expect(shop.call('POST', `/api/bills/${bill.id}/due`, { customerId, version: 1 }).status).toBe(400));
    shop.good('POST', '/api/phone/moved');
    const answer = shop.call('POST', `/api/bills/${bill.id}/due`, { customerId: guest.id, version: bill.version });
    expect([answer.status, answer.body.code]).toEqual([409, 'moved']);
    expect(shop.db.all('SELECT * FROM due')).toEqual([]);
    ["'; DROP TABLE customer; --", '%', '\\'].forEach((search) => expect(shop.good('GET', `/api/customers?search=${encodeURIComponent(search)}`)).toEqual([]));
    expect(shop.errors).toEqual([]);
  });
});
