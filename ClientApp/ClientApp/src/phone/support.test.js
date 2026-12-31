import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';
import { save } from './store.js';

const message = (answer) => [answer.status, answer.body?.message];
const code = (n) => String(n).padStart(32, '0');
const write = (shop, n, more) => shop.call('POST', '/api/feedback', { kind: 'idea', text: 'Bigger letters please', page: '/account/feedback', language: 'gu', clientId: code(n), ...more });
const known = (shop) => { save(shop.db, 'set-up', { mobile: '9825012345', type: 'tea-stall', at: '2026-12-28T04:00:00Z' }); save(shop.db, 'licence', { key: 'POS-1', plan: 'yearly' }); };

describe.skipIf(!hasSqlite)('OFFA20f support and feedback', () => {
  it('a line waits in the phone, goes out once and the answer comes back', async () => {
    const shop = await openShop();
    const { id } = write(shop, 1).body;
    expect(write(shop, 1).body.id).toBe(id); // the same press twice
    expect(shop.engine.support.ask('3.3.0')).toBeNull(); // our server does not know this shop yet
    known(shop);
    const ask = shop.engine.support.ask('3.3.0');
    expect(ask).toEqual({ key: 'POS-1', open: [], items: [{ clientId: code(1), kind: 'idea', text: 'Bigger letters please', page: '/account/feedback', business: 'Phone Chai', businessType: 'tea-stall',
      userName: expect.any(String), role: 'admin', phone: '9825012345', version: '3.3.0', device: 'Android', language: 'gu', createdAt: expect.any(String) }] });
    expect(shop.engine.support.isSent(id)).toBe(false);
    shop.engine.support.answered([{ clientId: code(1), status: 'new', answer: null, answeredAt: null }]);
    expect(shop.engine.support.isSent(id)).toBe(true);
    expect(shop.engine.support.ask('3.3.0')).toEqual({ key: 'POS-1', items: [], open: [code(1)] });
    shop.engine.support.answered([{ clientId: code(1), status: 'done', answer: ' It is there now. ', answeredAt: '2026-12-30T05:00:00Z' }, { clientId: 'nobody', status: 'done' }]);
    expect(shop.good('GET', '/api/feedback')).toEqual([expect.objectContaining({ id, sent: true, status: 'done', answer: 'It is there now.', answeredAt: '2026-12-30T05:00:00Z' })]);
    expect(shop.engine.support.ask('3.3.0')).toBeNull();
  });

  it('refuses the same as the server, and rubbish from outside changes nothing (negative)', async () => {
    const shop = await openShop();
    expect([write(shop, 1, { kind: 'x' }), write(shop, 1, { text: ' abc ' }), write(shop, 1, { text: 'x'.repeat(1001) }), write(shop, 1, { clientId: 'x' })].map(message))
      .toEqual([[400, 'Choose problem, idea or other.'], [400, 'Write a few words more, so that we understand it.'], [400, 'Keep it under 1,000 letters.'], [400, 'Try again.']]);
    for (let n = 1; n <= 50; n += 1) expect(write(shop, n).status).toBe(200);
    expect(message(write(shop, 51))).toEqual([429, 'That is a lot for one day. Please call or message us instead.']);
    [null, 'x', {}, [{}]].forEach((lines) => shop.engine.support.answered(lines));
    shop.engine.support.answered([{ clientId: code(1), status: 'gone', answer: 7 }]);
    expect(shop.good('GET', '/api/feedback').find((f) => f.id === 1)).toMatchObject({ status: 'new', answer: null, sent: true });
  });

  it('keeps whom to call for the time without internet', async () => {
    const shop = await openShop();
    expect([shop.good('GET', '/api/about').whatsApp, shop.engine.support.needed()]).toEqual([null, true]);
    shop.engine.support.heard({ companyName: 'Vyom Solutions', productName: 'AllInOne POS', whatsApp: '9876500000', phone: '', email: 5, secret: 'x' });
    expect(shop.good('GET', '/api/about')).toMatchObject({ whatsApp: '9876500000', phone: null, email: null, phoneAlone: true });
    expect(shop.good('GET', '/api/about')).not.toHaveProperty('secret');
    [null, {}, { companyName: '' }].forEach((said) => shop.engine.support.heard(said));
    expect([shop.good('GET', '/api/about').whatsApp, shop.engine.support.needed()]).toEqual(['9876500000', false]);
  });
});
