import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasSqlite, openTestDb } from './testDb.js';
import { openShop } from './testShop.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import { installPhone } from './install.js';
import server from './server-import.json';

describe.skipIf(!hasSqlite)('SCANOFF1 many dishes at once', () => {
  it("gives the server's answer to every step, wrong rows too", async () => sameAsServer(await emptyShop('2026-12-29T05:00:00Z'), server.steps));

  it('marks the scanned dishes that are on the menu, and leaves out what has no name or price (negative)', async () => {
    const shop = await openShop();
    const read = shop.good('POST', '/api/admin/menu/scan', { scansLeftToday: 4, items: [{ category: '', name: shop.chai.name.toUpperCase(), price: 9, isVeg: true }, { category: 'A', name: 'New', price: 9.5, isVeg: false }, { name: '', price: 1 }, { name: 'x', price: -1 }] });
    expect(read).toEqual({ scansLeftToday: 4, items: [
      { category: 'Other', name: shop.chai.name.toUpperCase(), price: 9, isVeg: true, description: null, alreadyOnMenu: true }, { category: 'A', name: 'New', price: 9.5, isVeg: false, description: null, alreadyOnMenu: false }] });
  });
});

describe.skipIf(!hasSqlite)('SCANOFF1 the photos of a menu', () => {
  afterEach(() => vi.useRealTimers());
  const DISH = { category: 'Tea', name: 'Lemon Tea', price: 15, isVeg: true, description: null, alreadyOnMenu: false };
  async function phone(answer, more = {}) {
    const kept = new Map([['pos.lang', 'en']]);
    const store = (map) => ({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) });
    const db = await openTestDb();
    const page = {
      location: { href: 'https://phone.test/admin/menu/scan', origin: 'https://phone.test' }, console, crypto, dispatchEvent: vi.fn(), sessionStorage: store(new Map()), localStorage: store(kept),
      fetch: vi.fn(answer), AioDb: { query: (sql, params) => { try { return JSON.stringify({ rows: db.all(sql, JSON.parse(params)) }); } catch (e) { return JSON.stringify({ error: e.message }); } }, begin: () => '', commit: () => '', rollback: () => '' }, ...more,
    };
    const outside = page.fetch;
    installPhone(page);
    const scan = async () => { const form = new FormData(); form.append('photos', new Blob(['x'])); const res = await page.fetch('/api/admin/menu/scan', { method: 'POST', body: form }); return [res.status, await res.json()]; };
    return { outside, page, scan, kept, form: () => outside.mock.calls[0] };
  }
  const says = (status, body) => async () => new Response(JSON.stringify(body), { status });
  it('OFFA20e: a supplier bill goes out only when somebody with the right is in the app (negative)', async () => {
    const { outside, page } = await phone(says(200, { lines: [] }));
    const send = () => page.fetch('/api/retail/purchases/photo', { method: 'POST', body: new FormData() });
    const post = (url, body) => page.fetch(url, { method: 'POST', body: JSON.stringify(body) });
    expect((await post('/api/phone/setup', { name: 'Asha Kirana', type: 'grocery', mobile: '9876543210', salt: 'ab'.repeat(16), proof: 'ab'.repeat(16) })).status).toBeLessThan(300);
    await post('/api/auth/logout', {});
    expect((await send()).status).toBe(401);
    expect(outside).not.toHaveBeenCalled();
    page.sessionStorage.setItem('phone-open', 'yes');
    const res = await send();
    expect([res.status, await res.json()]).toEqual([200, { lines: [] }]);
    expect(outside.mock.calls[0][0]).toContain('/api/offline-app/bill-scan?phone=');
  });

  it('go to our server alone, with a number that stays the same, and nothing about the shop', async () => {
    const { scan, outside, kept } = await phone(says(200, { items: [DISH], scansLeftToday: 4 }));
    expect(await scan()).toEqual([200, { items: [DISH], scansLeftToday: 4 }]);
    await scan();
    const [[url, sent], [again]] = outside.mock.calls;
    expect(url).toMatch(/^https:\/\/vyompos\.in\/api\/offline-app\/menu-scan\?phone=[0-9a-f]{32}$/);
    expect([again, url.endsWith(kept.get('phone-id'))]).toEqual([url, true]);
    expect([sent.method, [...sent.body.keys()], Object.keys(sent)]).toEqual(['POST', ['photos'], ['method', 'body']]);
  });

  it('say that they need internet when there is none (negative)', async () => {
    const none = await phone(says(200, {}), { navigator: { onLine: false } });
    expect(await none.scan()).toEqual([503, { title: expect.stringContaining('This needs internet.') }]);
    expect(none.outside).not.toHaveBeenCalled();
    const broken = await phone(async () => { throw new TypeError('Failed to fetch'); });
    expect(await broken.scan()).toEqual([503, { title: expect.stringContaining('This needs internet.') }]);
  });

  it('do not blame the internet when only our server does not know the address yet (negative)', async () => {
    const early = await phone(async (url) => { if (url.includes('/api/')) throw new TypeError('Failed to fetch'); return new Response(null); });
    expect(await early.scan()).toEqual([503, { title: expect.stringContaining('cannot be read right now') }]);
    expect(early.outside.mock.calls.map(([url]) => url)[1]).toBe('https://vyompos.in/');
  });

  it.each([[400, { errors: { photos: ['Use JPG, PNG or WebP photos.'] } }, { errors: { photos: ['Use JPG, PNG or WebP photos.'] } }], [429, { title: 'x' }, { title: expect.stringContaining('tomorrow') }],
    [404, null, { title: expect.stringContaining('from a file') }], [503, { title: 'not set up' }, { title: expect.stringContaining('from a file') }]])('when the server says %i the page can show why (negative)', async (status, body, shown) => {
    expect(await (await phone(says(status, body))).scan()).toEqual([status, shown]);
  });
});
