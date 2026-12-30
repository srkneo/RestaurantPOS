import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { save } from './store.js';
import { dueSettings } from './khata.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-credit.json';

const NEXT_DAY = 86400000;
async function yesterdaysBill() {
  const shop = await openShop();
  const bill = shop.payAll(shop.bill()).body;
  shop.clock.now = new Date(shop.clock.now.getTime() + NEXT_DAY);
  const credit = (b = bill, more) => shop.call('POST', `/api/bills/${b.id}/credit-note`, { reason: 'Food was cold', refundMethod: 'Cash', version: b.version, ...more });
  return { ...shop, paid: bill, credit };
}

describe.skipIf(!hasSqlite)('OFFA14a credit notes and tips', () => {
  it("gives the server's answer to every step and in every report, wrong entries too", async () => {
    const shop = await emptyShop('2026-12-28T04:25:00Z');
    expect(dueSettings(shop.db).dueEnabled).toBe(true);
    sameAsServer(shop, server.steps);
  });

  it('without an open drawer the money is still given back, and nothing of the bill changes', async () => {
    const shop = await yesterdaysBill();
    const note = shop.credit();
    expect(note).toMatchObject({ status: 201, body: { refundMethod: 'Cash', refundAmount: shop.paid.total, bill: { status: 'Paid', total: shop.paid.total } } });
    expect(note.body.bill.creditedAt).toBe(note.body.issuedAt);
    expect(shop.good('GET', '/api/shifts/current')).toEqual({ shift: null });
  });

  it('a refused credit note takes no number (negative)', async () => {
    const shop = await yesterdaysBill();
    expect(shop.credit(shop.paid, { reason: '' }).status).toBe(400);
    expect(shop.credit(shop.paid, { version: 99 }).status).toBe(409);
    expect(shop.credit().body.number).toBe('CN/26-27/0000001');
    expect(shop.good('GET', '/api/credit-notes')).toHaveLength(1);
  });

  it('starts at 1 in April, and after a lost phone goes on with the letter of the bills', async () => {
    const shop = await yesterdaysBill();
    shop.credit();
    shop.clock.now = new Date('2027-04-01T10:00:00Z');
    const late = shop.payAll(shop.bill()).body;
    shop.clock.now = new Date('2027-04-02T10:00:00Z');
    expect(shop.credit(late).body.number).toBe('CN/27-28/0000001');
    const again = shop.payAll(shop.bill()).body;
    const phone = createEngine(await carryOver(shop.db, 'backup'), { clock: () => new Date('2027-04-03T10:00:00Z') });
    const made = phone.handle({ method: 'POST', url: `/api/bills/${again.id}/credit-note`, body: { reason: 'Cold', refundMethod: 'Cash', version: again.version } });
    expect(made.body.number).toBe('CNB/27-28/000001');
    expect(phone.handle({ url: '/api/credit-notes?date=2027-04-02' }).body).toHaveLength(1);
  });

  it('a phone that was moved makes no credit note and takes no tip (negative)', async () => {
    const shop = await yesterdaysBill();
    save(shop.db, 'moved', { at: '2026-12-29T09:00:00Z' });
    shop.good('POST', '/api/phone/moved');
    expect(shop.credit().status).toBe(409);
    expect(shop.call('POST', `/api/bills/${shop.paid.id}/tips`, { method: 'Cash', amount: 5 }).status).toBe(409);
  });
});
