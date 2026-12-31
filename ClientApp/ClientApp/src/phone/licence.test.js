import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasSqlite, openTestDb } from './testDb.js';
import { carryOver } from './testShop.js';
import { createEngine, memorySession } from './engine.js';
import { askLicence } from './online.js';

const DAY = 86400000;
const PHONE = 'ab'.repeat(16);
const START = '2026-12-01T06:00:00.000Z';
const OFFERS = [{ plan: 'monthly', amount: 100, link: 'upi://pay?am=100.00' }, { plan: 'yearly', amount: 1000, link: 'upi://pay?am=1000.00' }];
const after = (days, from = START) => new Date(Date.parse(from) + days * DAY).toISOString();

describe.skipIf(!hasSqlite)('OFFA9 licence of the offline app', () => {
  async function shop() {
    const db = await openTestDb();
    const clock = { now: new Date(START) };
    const errors = [];
    const engine = createEngine(db, { clock: () => clock.now, session: memorySession(), report: (e) => errors.push(e) });
    const call = (method, url, body) => engine.handle({ method, url, body });
    call('POST', '/api/phone/setup', { name: 'Asha Tea', type: 'tea-stall', mobile: '9825012345', salt: 'ab'.repeat(16), proof: '12'.repeat(32) });
    const item = call('GET', '/api/menuitems').body[0];
    const order = () => call('POST', '/api/orders', { orderType: 'Takeaway', items: [{ menuItemId: item.id, quantity: 1 }] });
    const at = (days) => { clock.now = new Date(after(days)); const { state, daysLeft, lockDays, locked } = call('GET', '/api/phone/licence').body; return [state, lockDays ?? daysLeft, locked]; };
    const heard = (more, status = 200) => engine.licence.heard({ status, body: { key: 'POS-1', plan: 'trial', paidUntil: after(30), checkBefore: null, waiting: null, rejected: false, offers: OFFERS, now: clock.now.toISOString(), ...more } });
    return { db, clock, engine, call, order, at, heard, errors };
  }

  it('30 days free without internet, a warning, a week more, then only new orders stop', async () => {
    const s = await shop();
    expect([s.at(0), s.at(20), s.at(25.5), s.at(30.5), s.at(36.9)]).toEqual([['trial', 30, false], ['trial', 10, false], ['ending', 5, false], ['grace', 7, false], ['grace', 1, false]]);
    const { orderId } = s.order().body;
    expect(s.at(37.1)).toEqual(['ended', 0, true]);
    expect(s.order()).toMatchObject({ status: 402, body: { code: 'licence-ended' } });
    const bill = s.call('POST', `/api/orders/${orderId}/bill`, {});
    expect(bill.status).toBe(201);
    expect(s.call('POST', `/api/bills/${bill.body.id}/payments`, { method: 'Upi', amount: bill.body.amountDue, version: 1 }).status).toBe(200);
    expect(['/api/reports/day', '/api/phone/backup', '/api/orders'].map((url) => s.call('GET', url).status)).toEqual([200, 200, 200]);
    s.heard({ plan: 'yearly', paidUntil: after(402) });
    expect(s.order().status).toBe(200);
    expect([s.at(37.1), s.at(390)]).toEqual([['active', 365, false], ['ending', 12, false]]);
    expect(s.errors).toEqual([]);
  });

  it('a payment must be checked within 10 days, else a warning and a week later no new orders', async () => {
    const s = await shop();
    s.heard({ plan: 'monthly', paidUntil: after(60), checkBefore: after(10), waiting: { plan: 'monthly', amount: 100 } });
    expect([s.at(9), s.at(11), s.at(18)]).toEqual([['active', 51, false], ['check', 6, false], ['ended', 0, true]]);
    s.heard({ plan: 'monthly', paidUntil: after(60) });
    expect(s.at(18)).toEqual(['active', 42, false]);
  });

  it('a no of the server gives a week, a yes takes it back, and no internet changes nothing (negative)', async () => {
    const s = await shop();
    s.heard({ paidUntil: after(300), plan: 'yearly' });
    s.at(5);
    s.heard({ message: 'This licence is now used on another phone.' }, 403);
    s.at(6);
    s.heard({ message: 'This licence is now used on another phone.' }, 403);
    expect(s.at(11)).toEqual(['refused', 1, false]);
    expect(s.at(12.5)).toEqual(['ended', 0, true]);
    [0, 429, 500, 503].forEach((status) => s.heard({}, status));
    expect(s.at(12.5)[0]).toBe('ended');
    s.heard({ paidUntil: after(300), plan: 'yearly' });
    expect(s.at(12.5)[0]).toBe('active');
  });

  it('a clock set back wins no days; the server puts a clock right that was too far ahead', async () => {
    const s = await shop();
    s.at(40);
    s.engine.tick();
    expect(s.at(3)).toEqual(['ended', 0, true]);
    s.heard({ paidUntil: after(30) });
    expect(s.at(3)).toEqual(['trial', 27, false]);
  });

  it('asks once a day and sends the shop, never a bill; after a move it says so', async () => {
    const s = await shop();
    expect(s.engine.licence.due()).toBe(true);
    expect(s.engine.licence.ask()).toEqual({ key: null, mobile: '9825012345', business: 'Asha Tea', type: 'tea-stall', since: START, takeOver: false });
    s.heard({});
    expect([s.engine.licence.due(), s.engine.licence.ask().key]).toEqual([false, 'POS-1']);
    s.at(1.1);
    expect(s.engine.licence.due()).toBe(true);
    const there = createEngine(await carryOver(s.db, 'move'), { clock: () => s.clock.now });
    expect(there.licence.ask()).toMatchObject({ key: 'POS-1', takeOver: true });
  });

  it('a phone that is not set up asks nothing and is not stopped (negative)', async () => {
    const engine = createEngine(await openTestDb(), {});
    expect([engine.licence.due(), engine.licence.ask(), engine.handle({ url: '/api/phone/licence' }).body.locked]).toEqual([false, null, false]);
  });
});

describe('OFFA9 the way to our server', () => {
  const page = (more) => ({ localStorage: { getItem: (k) => (k === 'phone-id' ? PHONE : null), setItem() {} }, AioPhone: { about: () => '{"version":"3.3.0","number":"cd","play":false}' }, ...more });
  afterEach(() => vi.restoreAllMocks());

  it('sends the facts, the version and the numbers of the phone', async () => {
    const send = vi.fn(async () => new Response('{"key":"POS-1"}'));
    expect(await askLicence(page(), send, '/claim', { key: 'POS-1', plan: 'monthly' })).toEqual({ status: 200, body: { key: 'POS-1' } });
    expect(send.mock.calls[0][0]).toBe('https://vyompos.in/api/offline-app/licence/claim');
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ key: 'POS-1', plan: 'monthly', phone: PHONE, machine: 'cd', version: '3.3.0' });
  });

  it('without internet or without an answer it says that this needs internet (negative)', async () => {
    const send = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const none = { status: 0, body: { title: expect.stringMatching(/needs internet/) } };
    expect(await askLicence(page(), send, '', {})).toEqual(none);
    expect(await askLicence(page({ navigator: { onLine: false } }), send, '', {})).toEqual(none);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
