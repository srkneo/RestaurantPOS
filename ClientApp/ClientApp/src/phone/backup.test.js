import { beforeEach, describe as group, expect, it } from 'vitest';
import { createEngine } from './engine.js';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';

const describe = group.skipIf(!hasSqlite);
const NOW = new Date('2026-12-28T11:00:00Z');
let old;
beforeEach(async () => {
  old = await openShop();
  old.payAll(old.bill());
  old.bill({ discountPercent: 10 });
});

async function newPhone(from, kind) {
  const db = await carryOver(from, kind);
  const engine = createEngine(db, { clock: () => NOW });
  return { db, call: (method, url, body) => engine.handle({ method, url, body }) };
}
const sell = (phone) => phone.call('POST', '/api/orders', { orderType: 'Takeaway', items: [{ menuItemId: old.chai.id, quantity: 1 }] });
const nextNumber = (phone) => phone.call('POST', `/api/orders/${sell(phone).body.orderId}/bill`, {}).body.invoiceNumber;

describe('move to a new phone', () => {
  it('brings everything over, and the bill numbers and tokens go on', async () => {
    const fresh = await newPhone(old.db, 'move');
    ['/api/admin/menu/items', '/api/admin/menu/categories', '/api/orders', '/api/bills', '/api/bills/1', '/api/bills/2', '/api/admin/store', '/api/admin/billing-settings']
      .forEach((url) => expect(fresh.call('GET', url).body, url).toEqual(old.good('GET', url)));
    expect(nextNumber(fresh)).toBe('INV/26-27/000003');
    expect(sell(fresh).body.tokenNumber).toBe(4);
  });

  it('stops selling on the old phone, where the old bills can still be read', () => {
    const { orderId } = old.order();
    old.good('POST', '/api/phone/moved');
    [sell(old), old.call('POST', `/api/orders/${orderId}/bill`, {}), old.call('POST', '/api/bills/2/payments', {}), old.call('POST', '/api/bills/2/void', {})]
      .forEach((answer) => expect(answer).toMatchObject({ status: 409, body: { code: 'moved' } }));
    expect(old.good('GET', '/api/bills')).toHaveLength(2);
    expect(old.good('GET', '/api/phone/backup')).toMatchObject({ moved: true, bills: 2 });
  });

  it('sells again on the new phone when the file was made a second time, after the old one had stopped', async () => {
    old.good('POST', '/api/phone/moved');
    const fresh = await newPhone(old.db, 'move');
    expect(fresh.call('GET', '/api/phone').body.moved).toBe(false);
    expect(nextNumber(fresh)).toBe('INV/26-27/000003');
  });

  it('gives no number twice when the owner stays with the old phone after all', async () => {
    const fresh = await newPhone(old.db, 'move');
    old.good('POST', '/api/phone/moved');
    old.good('DELETE', '/api/phone/moved');
    old.good('DELETE', '/api/phone/moved');
    expect([nextNumber(fresh), nextNumber(old)]).toEqual(['INV/26-27/000003', 'INVB/26-27/00001']);
  });
});

describe('backup of a lost phone', () => {
  it('goes on with a new series, once, also when the app opens again', async () => {
    const fresh = await newPhone(old.db, 'backup');
    expect(nextNumber(old)).toBe('INV/26-27/000003');
    expect(nextNumber(fresh)).toBe('INVB/26-27/00001');
    const again = createEngine(fresh.db, { clock: () => NOW });
    expect(nextNumber({ call: (method, url, body) => again.handle({ method, url, body }) })).toBe('INVB/26-27/00002');
  });

  it('gives the next letter when it happens again, and keeps the series when nothing was sold yet', async () => {
    const second = await newPhone(old.db, 'backup');
    expect(nextNumber(await newPhone(second.db, 'backup'))).toBe('INVC/26-27/00001');
    const unused = await openShop();
    expect(nextNumber(await newPhone(unused.db, 'backup'))).toBe('INV/26-27/000001');
  });
});
