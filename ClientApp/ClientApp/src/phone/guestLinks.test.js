import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPhone } from './install.js';
import { phoneDb } from './phoneDb.js';
import { averageOf } from './guestLinks.js';
import { save, read } from './store.js';
import { hasSqlite, nodeSqlite } from './testDb.js';
import { openShop } from './testShop.js';

const TOKEN = /^p[0-9a-f]{32}$/;
const qr = (text) => `<svg>${text}</svg>`;
const known = (shop) => save(shop.db, 'licence', { key: 'PHONE-1' });
const feedback = (shop, enabled = true) => shop.good('PUT', '/api/admin/feedback-setting', { enabled });
const billQr = (shop, billQrOnBill = true) => shop.good('PUT', '/api/admin/billing-settings', { ...shop.good('GET', '/api/admin/billing-settings'), billQrOnBill });
const star = (token, rating, ratedAt = '2026-12-28T10:30:00.123456Z', comment = null) => ({ token, rating, comment, ratedAt });

describe.skipIf(!hasSqlite)('OFFA20c links for guests', () => {
  it('no bill has a link until the owner switches one on (negative)', async () => {
    const shop = await openShop({ qr });
    known(shop);
    const bill = shop.bill();
    expect(bill.shareToken).toBeNull();
    expect(shop.good('GET', '/api/admin/feedback-setting')).toEqual({ enabled: false });
    expect(shop.good('GET', '/api/print-settings')).toMatchObject({ feedbackReady: false, billQrOnBill: false });
    expect(['feedback-link', 'feedback-qr.svg', 'bill-qr.svg'].map((what) => shop.call('GET', `/api/bills/${bill.id}/${what}`).status)).toEqual([404, 404, 404]);
    expect(shop.good('GET', `/api/bills/${bill.id}/qr-texts`)).toMatchObject({ feedback: null, billLink: null });
    expect(shop.engine.guests.bills()).toBeNull();
    expect(shop.engine.guests.ask()).toBeNull();
    expect(shop.db.all('SELECT * FROM bill_link')).toEqual([]);
  });

  it('a new bill gets a link; its QR codes and texts lead to our website', async () => {
    const shop = await openShop({ qr });
    feedback(shop);
    const { id, shareToken } = shop.bill();
    expect(shareToken).toMatch(TOKEN);
    expect(shop.good('GET', '/api/print-settings')).toMatchObject({ feedbackReady: true, billQrOnBill: false });
    expect(shop.good('GET', `/api/bills/${id}/feedback-link`)).toEqual({ token: shareToken });
    expect(shop.good('GET', `/api/bills/${id}/feedback-qr.svg?origin=https://appassets.example`)).toEqual({ svg: `<svg>https://vyompos.in/feedback/${shareToken}</svg>` });
    expect(shop.call('GET', `/api/bills/${id}/bill-qr.svg`).status).toBe(404); // not switched on
    billQr(shop);
    expect(shop.good('GET', `/api/bills/${id}/bill-qr.svg`)).toEqual({ svg: `<svg>https://vyompos.in/bill/${shareToken}</svg>` });
    expect(shop.good('GET', `/api/bills/${id}/qr-texts`)).toMatchObject({ feedback: `https://vyompos.in/feedback/${shareToken}`, billLink: `https://vyompos.in/bill/${shareToken}` });
    expect(shop.good('GET', '/api/admin/audit').some((line) => JSON.stringify(line).includes('FeedbackOnBill'))).toBe(false); // no set-up yet: no log
  });

  it('an older bill gets its link when somebody asks; a void bill has no QR code', async () => {
    const shop = await openShop({ qr });
    const old = shop.bill();
    billQr(shop);
    expect(shop.good('GET', `/api/bills/${old.id}`).shareToken).toBeNull();
    const { billLink } = shop.good('GET', `/api/bills/${old.id}/qr-texts`);
    expect(billLink).toBe(`https://vyompos.in/bill/${shop.good('GET', `/api/bills/${old.id}`).shareToken}`);
    known(shop);
    const [first] = shop.engine.guests.bills();
    expect(first.body.feedback).toBe(false);
    shop.engine.guests.sent(first);
    expect(shop.engine.guests.bills()).toBeNull();
    feedback(shop);
    shop.good('GET', `/api/bills/${old.id}/feedback-link`);
    expect(shop.engine.guests.bills()[0].body).toMatchObject({ feedback: true, token: first.body.token });
    shop.good('POST', `/api/bills/${old.id}/void`, { version: old.version, reason: 'wrong dish' });
    expect(shop.call('GET', `/api/bills/${old.id}/bill-qr.svg`).status).toBe(404);
    expect(shop.good('GET', `/api/bills/${old.id}/qr-texts`)).toMatchObject({ feedback: null, billLink: null });
  });

  it('sends a bill once, again after it was paid, and never the mobile number or address of the guest', async () => {
    const shop = await openShop();
    feedback(shop);
    const { orderId } = shop.order(undefined, { customerName: 'Riya', customerPhone: '9825011111' });
    const bill = shop.good('POST', `/api/orders/${orderId}/bill`, {});
    expect(shop.engine.guests.bills()).toBeNull(); // our server does not know this phone yet
    known(shop);
    const [one] = shop.engine.guests.bills();
    expect(one.body).toMatchObject({ key: 'PHONE-1', token: bill.shareToken, feedback: true, paperWidth: 58, printLanguage: 'en', bill: { invoiceNumber: bill.invoiceNumber, total: 55, status: 'Unpaid', store: { restaurantName: 'Phone Chai' } } });
    expect(JSON.stringify(one.body)).not.toContain('9825011111');
    shop.engine.guests.sent(one);
    expect(shop.engine.guests.bills()).toBeNull();
    shop.payAll(bill);
    expect(shop.engine.guests.bills()[0].body.bill).toMatchObject({ status: 'Paid', amountDue: 0 });
    shop.clock.now = new Date('2027-07-01T10:00:00Z');
    expect(shop.engine.guests.bills()).toBeNull(); // our server deletes it after 180 days
  });

  it('stars come back once, count in the reports, and 1 or 2 stars are told at once', async () => {
    const shop = await openShop();
    feedback(shop);
    known(shop);
    const [a, b, c] = [shop.bill(), shop.bill(), shop.bill()];
    expect(shop.engine.guests.ask()).toBeNull(); // nothing is on our server yet
    shop.engine.guests.bills().forEach(shop.engine.guests.sent);
    expect(shop.engine.guests.ask()).toEqual({ key: 'PHONE-1', after: null });
    expect(shop.engine.guests.heard([star(a.shareToken, 5, '2026-12-28T10:20:00Z', ' Very good '), star(b.shareToken, 2, undefined, '=cold, "bad"')])).toEqual([{ rating: 2, label: 'Takeaway', number: b.invoiceNumber }]);
    expect(shop.engine.guests.ask().after).toBe('2026-12-28T10:30:00.123456Z');
    expect(shop.engine.guests.heard([star(b.shareToken, 1), star(c.shareToken, 6), star(c.shareToken, 3, 'x'), star('p0', 5), null])).toEqual([]);
    expect(shop.engine.guests.heard('rubbish')).toEqual([]);
    expect(shop.good('GET', '/api/admin/feedback')).toEqual({ count: 2, average: 3.5, items: [
      { id: 2, invoiceNumber: b.invoiceNumber, rating: 2, comment: '=cold, "bad"', createdAt: '2026-12-28T10:30:00.123Z' }, { id: 1, invoiceNumber: a.invoiceNumber, rating: 5, comment: 'Very good', createdAt: '2026-12-28T10:20:00.000Z' }] });
    expect(shop.good('GET', '/api/admin/feedback.csv')).toEqual({ file: 'guest-feedback.csv', type: 'text/csv',
      text: `\ufeffDate (UTC),Bill,Stars,Comment\r\n2026-12-28 10:20,${a.invoiceNumber},5,Very good\r\n2026-12-28 10:30,${b.invoiceNumber},2,"'=cold, ""bad"""\r\n` });
    expect(shop.good('GET', '/api/reports/day')).toMatchObject({ feedbackCount: 2, feedbackAverage: 3.5 });
    expect(shop.good('GET', '/api/reports/sales')).toMatchObject({ feedbackCount: 2, feedbackAverage: 3.5 });
    expect(shop.good('GET', '/api/reports/day?date=2026-12-27')).toMatchObject({ feedbackCount: 0, feedbackAverage: null });
  });

  it('asks every few minutes after a bill, later once an hour', async () => {
    const shop = await openShop();
    feedback(shop);
    known(shop);
    shop.bill();
    shop.engine.guests.bills().forEach(shop.engine.guests.sent);
    shop.engine.guests.heard([]);
    expect(shop.engine.guests.ask()).not.toBeNull();
    shop.clock.now = new Date('2026-12-28T14:00:00Z');
    shop.engine.guests.heard([]);
    expect(shop.engine.guests.ask()).toBeNull();
    shop.clock.now = new Date('2026-12-28T15:00:00Z');
    expect(shop.engine.guests.ask()).not.toBeNull();
    shop.clock.now = new Date('2027-07-01T10:00:00Z');
    expect(shop.engine.guests.ask()).toBeNull();
  });

  it('a grocery shop has no feedback (negative)', async () => {
    const shop = await openShop();
    save(shop.db, 'set-up', { type: 'grocery', mobile: '9825012345', at: '2026-12-28T04:00:00Z' });
    expect([shop.call('GET', '/api/admin/feedback-setting').status, shop.call('PUT', '/api/admin/feedback-setting', { enabled: true }).status]).toEqual([403, 403]);
    expect(shop.good('GET', '/api/me/capabilities').capabilities).not.toContain('feedback');
    expect(read(shop.db, 'guest-feedback')).toBeNull();
  });
});

// Math.Round of the server: exactly in the middle goes to the even one.
it.each([[[], null], [[5], 5], [[4, 5], 4.5], [[4, 4, 4, 5], 4.2], [[4, 5, 5, 5], 4.8], [[1, 1, 2], 1.3], [[5, 5, 4], 4.7]])('average of %j', (stars, average) => expect(averageOf(stars)).toBe(average));

describe.skipIf(!hasSqlite)('OFFA20c the app sends and asks by itself', () => {
  let page;
  let answers;
  const later = [];
  beforeEach(() => {
    later.length = 0;
    const { DatabaseSync } = nodeSqlite;
    const sqlite = new DatabaseSync(':memory:');
    const quiet = (sql) => { try { sqlite.exec(sql); return ''; } catch (error) { return error.message; } };
    const AioDb = { query: (sql, params) => { try { return JSON.stringify({ rows: sqlite.prepare(sql).all(...JSON.parse(params)) }); } catch (error) { return JSON.stringify({ error: error.message }); } }, begin: () => quiet('BEGIN'), commit: () => quiet('COMMIT'), rollback: () => quiet('ROLLBACK') };
    const kept = new Map();
    const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
    answers = { bill: 204, ratings: [] };
    page = {
      crypto: globalThis.crypto, location: new URL('https://pos.phone/pos'), console: { error: vi.fn() }, dispatchEvent: vi.fn(), sessionStorage: storage, localStorage: storage, AioDb, navigator: { onLine: true },
      setTimeout: (work, after) => { if (after === 1000) later.push(work); }, setInterval: () => {},
      fetch: vi.fn(),
    };
    installPhone(page);
    save(phoneDb(AioDb), 'licence', { key: 'PHONE-1' });
  });
  afterEach(() => vi.restoreAllMocks());
  const send = async (method, url, body) => (await page.fetch(url, { method, body: JSON.stringify(body) })).json();
  const sell = async () => {
    await send('PUT', '/api/admin/feedback-setting', { enabled: true });
    const { orderId } = await send('POST', '/api/orders', { items: [{ openName: 'Chai', openPrice: 20 }] });
    return send('POST', `/api/orders/${orderId}/bill`, {});
  };

  it('one second after a bill, and tells about a low rating', async () => {
    const calls = [];
    const server = async (url, init) => { calls.push([url, JSON.parse(init.body)]); return url.endsWith('/ratings') ? Response.json(answers.ratings) : new Response(null, { status: answers.bill }); };
    page = { ...page, fetch: server };
    installPhone(page);
    const bill = await sell();
    expect(later).toHaveLength(1);
    answers.ratings = [star(bill.shareToken, 1)];
    await later.pop()();
    expect(calls.map(([url]) => url)).toEqual(['https://vyompos.in/api/offline-app/bills', 'https://vyompos.in/api/offline-app/bills/ratings']);
    expect(calls[0][1]).toMatchObject({ key: 'PHONE-1', token: bill.shareToken, phone: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(page.dispatchEvent.mock.calls.map(([e]) => [e.type, e.detail]).filter(([type]) => type === 'phone-rating')).toEqual([['phone-rating', { rating: 1, label: 'Takeaway', number: bill.invoiceNumber }]]);
  });

  it('without internet, or when our server says no, the bill waits; a bill it never takes is not sent for ever (negative)', async () => {
    const calls = [];
    const server = async (url) => { calls.push(url); if (answers.bill === 0) throw new Error('no internet'); return new Response(null, { status: answers.bill }); };
    page = { ...page, fetch: server };
    installPhone(page);
    await sell();
    const pass = later.pop();
    page.navigator.onLine = false;
    await pass();
    expect(calls).toHaveLength(0);
    page.navigator.onLine = true;
    for (const status of [0, 403, 429, 500]) { answers.bill = status; await pass(); }
    expect(calls).toHaveLength(4);
    answers.bill = 400;
    await pass();
    answers.bill = 204;
    await pass();
    expect(calls.filter((url) => url.endsWith('/bills'))).toHaveLength(5);
  });
});
