import { afterEach, beforeEach, describe as group, expect, it, vi } from 'vitest';
import { installPhone } from './install.js';
import { phoneDb } from './phoneDb.js';
import { hasSqlite, nodeSqlite, openTestDb } from './testDb.js';

const describe = group.skipIf(!hasSqlite);

// The same text interface as the Kotlin class AioDb.
async function bridgeOf() {
  const { DatabaseSync } = nodeSqlite;
  const sqlite = new DatabaseSync(':memory:');
  const quiet = (sql) => { try { sqlite.exec(sql); return ''; } catch (error) { return error.message; } };
  return {
    query: (sql, params) => { try { return JSON.stringify({ rows: sqlite.prepare(sql).all(...JSON.parse(params)) }); } catch (error) { return JSON.stringify({ error: error.message }); } },
    begin: () => quiet('BEGIN'), commit: () => quiet('COMMIT'), rollback: () => quiet('ROLLBACK'),
  };
}

const memoryStorage = () => { const kept = new Map(); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) }; };
let page;
let outside;
beforeEach(async () => {
  outside = vi.fn(async () => new Response('outside'));
  page = { fetch: outside, location: new URL('https://pos.phone/pos'), console: { error: vi.fn() }, dispatchEvent: vi.fn(), sessionStorage: memoryStorage(), AioDb: await bridgeOf() };
  installPhone(page);
});
afterEach(() => vi.restoreAllMocks());

const send = (method, url, body) => page.fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('the pages of the offline app', () => {
  it('sell a tea without any call leaving the phone', async () => {
    const tea = await (await send('POST', '/api/admin/menu/categories', { name: 'Tea' })).json();
    const made = await send('POST', '/api/admin/menu/items', { name: 'Chai', price: 20, categoryId: tea.id, taxRate: 5 });
    expect(made.status).toBe(201);
    const { orderId } = await (await send('POST', '/api/orders', { items: [{ menuItemId: (await made.json()).id, quantity: 2 }] })).json();
    const bill = await (await send('POST', `/api/orders/${orderId}/bill`, {})).json();
    const paid = await send('POST', `/api/bills/${bill.id}/payments`, { method: 'Cash', amount: 40, version: 1 });
    expect(await paid.json()).toMatchObject({ total: 40, status: 'Paid' });
    expect(await (await page.fetch('/api/orders')).json()).toHaveLength(1);
    expect(outside).not.toHaveBeenCalled();
  });

  it('understand a Request, a full address, an answer without content and a call that is refused', async () => {
    expect((await page.fetch(new Request('https://pos.phone/api/store'))).ok).toBe(true);
    const made = await page.fetch(new Request('https://pos.phone/api/admin/menu/categories', { method: 'POST', body: '{"name":"Tea"}' }));
    expect(made.status).toBe(201);
    const item = await (await send('POST', '/api/admin/menu/items', { name: 'Chai', price: 20, categoryId: 1, taxRate: 5 })).json();
    const gone = await send('DELETE', `/api/admin/menu/items/${item.id}`);
    expect([gone.status, await gone.text()]).toEqual([204, '']);
    const refused = await send('POST', '/api/orders', { items: [] });
    expect([refused.status, await refused.json()]).toEqual([400, { message: 'Order must contain at least one item.' }]);
    expect((await page.fetch('/orderHub/negotiate?v=1', { method: 'POST' })).status).toBe(404);
    expect((await page.fetch('/api/orders', { method: 'POST', body: 'not json' })).status).toBe(400);
  });

  it('answer the app itself, with the number of its question', () => {
    page.AioEngine = { answer: vi.fn() };
    page.aioEngine('q1', { method: 'POST', url: '/api/admin/menu/categories', body: '{"name":"Tea"}' });
    page.aioEngine('q2', { method: 'GET', url: '/api/nothing', body: null });
    const [first, second] = page.AioEngine.answer.mock.calls.map(([id, text]) => [id, JSON.parse(text)]);
    expect(first).toEqual(['q1', { status: 201, type: 'application/json', body: expect.stringContaining('"name":"Tea"') }]);
    expect(second).toEqual(['q2', { status: 404, type: 'application/json', body: 'null' }]);
  });

  it('send a photo as a file and get it back, on both ways; a form without a file is refused', async () => {
    const tea = await (await send('POST', '/api/admin/menu/categories', { name: 'Tea' })).json();
    const { id } = await (await send('POST', '/api/admin/menu/items', { name: 'Chai', price: 20, categoryId: tea.id, taxRate: 5 })).json();
    const bytes = new Uint8Array(100000).map((_, i) => ([0xff, 0xd8, 0xff][i] ?? i % 251));
    const form = new FormData();
    form.append('file', new File([bytes], 'x.jpg', { type: 'image/jpeg' }));
    const { photoVersion } = await (await page.fetch(`/api/admin/menu/items/${id}/photo`, { method: 'PUT', body: form })).json();
    expect(photoVersion).toBeGreaterThan(0);
    const shown = await page.fetch(`/api/menu/items/${id}/photo?v=${photoVersion}`);
    expect(shown.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await shown.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
    page.AioEngine = { answer: vi.fn() };
    page.aioEngine('p', { method: 'GET', url: `/api/menu/items/${id}/photo`, body: null });
    expect(JSON.parse(page.AioEngine.answer.mock.calls[0][1])).toEqual({ status: 200, type: 'image/jpeg', base64: true, body: Buffer.from(bytes).toString('base64') });
    expect((await page.fetch(`/api/admin/menu/items/${id}/photo`, { method: 'PUT', body: new FormData() })).status).toBe(400);
  });

  it('get the UPI code as a picture, on both ways', async () => {
    await send('PUT', '/api/admin/billing-settings', { taxMode: 'None', billPrefix: 'INV', paperWidth: 58, printLanguage: 'en', upiId: 'chai@upi' });
    const { orderId } = await (await send('POST', '/api/orders', { items: [{ openName: 'Chai', openPrice: 20 }] })).json();
    const bill = await (await send('POST', `/api/orders/${orderId}/bill`, {})).json();
    const url = `/api/bills/${bill.id}/upi-qr.svg?due=20`;
    await vi.waitFor(async () => expect((await page.fetch(url)).status).toBe(200), { timeout: 5000 });
    const picture = await page.fetch(url);
    expect(picture.headers.get('content-type')).toBe('image/svg+xml');
    expect(await picture.text()).toMatch(/^<svg/);
    page.AioEngine = { answer: vi.fn() };
    page.aioEngine('q3', { method: 'GET', url, body: null });
    expect(JSON.parse(page.AioEngine.answer.mock.calls[0][1])).toMatchObject({ status: 200, type: 'image/svg+xml', body: expect.stringContaining('<svg') });
  });

  it('hear what Android says about the finger: only ok opens the app', async () => {
    const open = async () => (await send('POST', '/api/phone/finger', {})).status;
    page.aioFinger('cancel');
    expect(page.dispatchEvent.mock.calls.at(-1)[0]).toMatchObject({ type: 'phone-finger', detail: 'cancel' });
    expect(await open()).toBe(403);
    page.aioFinger('ok');
    expect([await open(), await open()]).toEqual([200, 403]);
  });

  it('hear what became of a file', () => {
    page.aioFiles({ type: 'saved', kind: 'move' });
    const [event] = page.dispatchEvent.mock.calls.at(-1);
    expect([event.type, event.detail]).toEqual(['phone-files', { type: 'saved', kind: 'move' }]);
  });

  it('leave other addresses alone', async () => {
    expect(await (await page.fetch('https://wa.me/api/x')).text()).toBe('outside');
    expect(await (await page.fetch('/assets/index.js')).text()).toBe('outside');
    expect(await (await page.fetch('/apiary')).text()).toBe('outside');
  });
});

describe('the bridge to SQLite', () => {
  it('takes back everything when the work, or the commit itself, fails', async () => {
    const bridge = await bridgeOf();
    const db = phoneDb(bridge);
    db.run('CREATE TABLE t (n INTEGER UNIQUE)');
    expect(() => db.tx(() => { db.run('INSERT INTO t VALUES (?)', [1]); db.run('INSERT INTO t VALUES (?)', [1]); })).toThrow('UNIQUE');
    expect(db.all('SELECT * FROM t')).toEqual([]);
    const { commit } = bridge;
    bridge.commit = () => 'disk full';
    expect(() => db.tx(() => db.run('INSERT INTO t VALUES (2)'))).toThrow('disk full');
    bridge.commit = commit;
    expect(db.all('SELECT * FROM t')).toEqual([]);
    db.tx(() => db.tx(() => db.run('INSERT INTO t VALUES (3)')));
    expect(db.all('SELECT * FROM t')).toEqual([{ n: 3 }]);
  });

  it('says it when the database can not be opened for writing', async () => {
    const db = phoneDb({ ...(await bridgeOf()), begin: () => 'database is locked' });
    expect(() => db.tx(() => 1)).toThrow('database is locked');
    expect((await openTestDb()).all('SELECT 1 AS n')[0].n).toBe(1);
  });
});

describe('OFFA20a what goes to our server', () => {
  const OURS = 'https://vyompos.in/api/offline-app/';
  const json = (status, body) => new Response(JSON.stringify(body), { status });
  beforeEach(() => { page.crypto = crypto; page.localStorage = memoryStorage(); page.navigator = { onLine: true }; });
  const dish = async () => {
    const tea = await (await send('POST', '/api/admin/menu/categories', { name: 'Tea' })).json();
    return (await (await send('POST', '/api/admin/menu/items', { name: 'Chai', price: 20, categoryId: tea.id, taxRate: 5 })).json()).id;
  };
  const search = async (q = 'chai') => { const res = await page.fetch(`/api/admin/menu/photo-search?q=${q}`); return [res.status, await res.json()]; };

  it('a photo search and the photo that was chosen: only the words and a number of the phone', async () => {
    const id = await dish();
    const photo = Buffer.from([0xff, 0xd8, 0xff, ...Array(40).fill(1)]).toString('base64');
    outside.mockImplementation(async (url) => (url.includes('/photos/55') ? json(200, { file: photo, credit: 'Image by Priya on Pixabay', creditUrl: 'https://pixabay.com/55/' }) : json(200, [{ id: 55 }])));
    expect(await search()).toEqual([200, [{ id: 55 }]]);
    const picked = await (await send('POST', `/api/admin/menu/items/${id}/photo/pixabay`, { photoId: 55 })).json();
    expect(picked).toMatchObject({ menuItemId: id, credit: 'Image by Priya on Pixabay' });
    expect((await page.fetch(`/api/menu/items/${id}/photo`)).headers.get('content-type')).toBe('image/jpeg');
    const asked = outside.mock.calls;
    expect(asked.map(([url]) => url.replace(/[0-9a-f]{32}$/, 'N'))).toEqual([`${OURS}photos?q=chai&phone=N`, `${OURS}photos/55?phone=N`]);
    expect(asked.map((call) => call[1])).toEqual([undefined, undefined]);
  });

  it('a photo search without internet, too short, or refused by the server says so and leaves the dish alone (negative)', async () => {
    const id = await dish();
    expect((await search('c'))[0]).toBe(400);
    expect(outside).not.toHaveBeenCalled();
    outside.mockImplementation(async () => json(429, { message: 'No more photo searches today.' }));
    expect(await search()).toEqual([429, { message: 'No more photo searches today.' }]);
    expect((await send('POST', `/api/admin/menu/items/${id}/photo/pixabay`, { photoId: 55 })).status).toBe(429);
    page.navigator.onLine = false;
    expect(await search()).toEqual([503, { message: expect.stringContaining('This needs internet.') }]);
    expect((await page.fetch(`/api/menu/items/${id}/photo`)).status).toBe(404);
  });

  it('an error waits in the phone until there is internet, then it goes once', async () => {
    outside.mockImplementation(async () => new Response(null, { status: 204 }));
    page.navigator.onLine = false;
    expect((await send('POST', '/api/client-errors', { message: 'x is not defined', stack: null, url: '/pos', source: 'react', version: '3.3.0' })).status).toBe(204);
    expect(outside).not.toHaveBeenCalled();
    page.navigator.onLine = true;
    await send('POST', '/api/client-errors', { message: 'second', url: '/orders' });
    await vi.waitFor(() => expect(outside).toHaveBeenCalledTimes(2));
    const [first, second] = outside.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)]);
    expect(first).toEqual([`${OURS}errors`, { message: 'x is not defined', stack: null, url: '/pos', source: 'offline react', version: '3.3.0' }]);
    expect(second[1]).toEqual({ message: 'second', url: '/orders', source: 'offline error' });
    await vi.waitFor(() => expect(page.localStorage.getItem('phone-errors')).toBe('[]'));
  });

  it('an error that cannot be sent is kept, at most 20, and never stops the page (negative)', async () => {
    outside.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    for (let i = 0; i < 25; i += 1) await send('POST', '/api/client-errors', { message: `e${i}` });
    const kept = JSON.parse(page.localStorage.getItem('phone-errors'));
    expect([kept.length, kept[0].message, kept[19].message]).toEqual([20, 'e5', 'e24']);
    page.localStorage.setItem('phone-errors', 'broken');
    expect((await send('POST', '/api/client-errors', { message: 'again' })).status).toBe(204);
  });

  it('OFFA20b the Help box asks the AI helper, takes added answers and tells what found none', async () => {
    page.AioPhone = { about: () => '{"version":"3.3.0","number":null,"play":false}' };
    outside.mockImplementation(async (url, init) => (url.includes('questions') ? new Response(null, { status: 204 }) : json(200, init ? { state: 'found', id: 'add-staff' } : url.includes('answers') ? { answers: [] } : { on: true, titles: 20 })));
    expect(await (await page.fetch('/api/help/ai')).json()).toEqual({ on: true, titles: 20 });
    expect(await (await send('POST', '/api/help/ai', { text: 'cashier kaise', choices: [{ id: 'add-staff', title: 'x' }] })).json()).toEqual({ state: 'found', id: 'add-staff' });
    expect((await send('POST', '/api/help/questions', { text: 'xyz', language: 'gu', page: '/pos', answerId: null })).status).toBe(204);
    expect(await (await page.fetch('/api/public/guide/help-answers')).json()).toEqual({ answers: [] });
    const phone = page.localStorage.getItem('phone-id');
    expect(outside.mock.calls.map(([url, init]) => [url, init ? JSON.parse(init.body) : null])).toEqual([
      [`${OURS}help-ai?phone=${phone}`, null], [`${OURS}help-ai`, { text: 'cashier kaise', choices: [{ id: 'add-staff', title: 'x' }], phone, version: '3.3.0' }],
      [`${OURS}questions`, { text: 'xyz', language: 'gu', page: '/pos', answerId: null, phone, version: '3.3.0' }], [`${OURS}help-answers?phone=${phone}`, null]]);
  });

  it('OFFA20b without internet the Help box goes on with the answers in the phone (negative)', async () => {
    page.navigator.onLine = false;
    expect((await page.fetch('/api/help/ai')).status).toBe(503);
    expect((await send('POST', '/api/help/questions', { text: 'xyz' })).status).toBe(503); // helpQuestions.js keeps it for later
    page.navigator.onLine = true;
    outside.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    expect((await page.fetch('/api/help/ai')).status).toBe(503);
  });

  it('OFFA9b a payment of the Play Store goes to our server, comes again until it was taken, and then only once', async () => {
    page.localStorage = memoryStorage();
    page.crypto = globalThis.crypto;
    page.AioPhone = { about: () => '{"version":"3.3.0","number":null,"play":true}' };
    page.AioDb.query("INSERT INTO setting (key, value) VALUES ('licence', '{\"key\":\"POS-1\"}'), ('set-up', '{\"mobile\":\"9825012345\",\"type\":\"tea-stall\"}')", '[]');
    const said = () => page.dispatchEvent.mock.calls.map(([e]) => e).filter((e) => e.type === 'phone-play').map((e) => e.detail);
    const google = async (paid) => { outside.mockClear(); page.dispatchEvent.mockClear(); page.aioPlay({ what: 'bought', paid }); await vi.waitFor(() => expect(said().length).toBe(2)); };
    const token = 'token-of-the-first-month';
    outside.mockImplementation(async () => new Response('{"message":"Google does not answer right now."}', { status: 503 }));
    await google([{ token, acknowledged: false }]);
    const [url, init] = outside.mock.calls[0];
    expect([url, JSON.parse(init.body)]).toEqual(['https://vyompos.in/api/offline-app/licence/play', expect.objectContaining({ key: 'POS-1', phone: page.localStorage.getItem('phone-id'), token })]);
    expect(said()[1]).toEqual({ what: 'later', message: null });
    outside.mockImplementation(async () => new Response('{"message":"This payment belongs to another shop. Contact support."}', { status: 403 }));
    await google([{ token, acknowledged: false }]);
    expect(said()[1]).toEqual({ what: 'later', message: 'This payment belongs to another shop. Contact support.' });

    const paidUntil = new Date(Date.now() + 40 * 86400000).toISOString();
    const play = { on: true, product: 'offline_pos', monthly: 'monthly', yearly: 'yearly', state: 'ACTIVE', plan: 'monthly', until: paidUntil, renews: true };
    outside.mockImplementation(async () => new Response(JSON.stringify({ key: 'POS-1', plan: 'monthly', paidUntil, checkBefore: null, waiting: null, rejected: false, offers: [], play, now: new Date().toISOString() })));
    await google([{ token, acknowledged: false }]);
    expect(said()[1]).toEqual({ what: 'paid', until: paidUntil });
    expect(await (await page.fetch('/api/phone/licence')).json()).toMatchObject({ state: 'active', plan: 'monthly', offers: [], play });
    outside.mockClear();
    page.aioPlay({ what: 'known', offers: [], paid: [{ token, acknowledged: true }] });
    await new Promise((done) => { setTimeout(done, 20); });
    expect(outside).not.toHaveBeenCalled();
  });

  it('OFFA20f feedback goes out with the licence, also later, and About shows the version of the app', async () => {
    page.AioPhone = { about: () => '{"version":"3.3.0","number":null,"play":false}' };
    const text = { kind: 'problem', text: 'The bill is too small', page: '/account/feedback', language: 'en', clientId: 'ab'.repeat(16) };
    expect(await (await send('POST', '/api/feedback', text)).json()).toEqual({ id: 1, sent: false }); // no licence yet
    expect(outside).not.toHaveBeenCalled();
    page.AioDb.query("INSERT INTO setting (key, value) VALUES ('licence', '{\"key\":\"POS-1\"}'), ('set-up', '{\"mobile\":\"9825012345\",\"type\":\"tea-stall\"}')", '[]');
    outside.mockImplementation(async () => json(200, { lines: [{ clientId: text.clientId, status: 'work', answer: null, answeredAt: null }] }));
    expect(await (await page.fetch('/api/feedback')).json()).toMatchObject([{ sent: true, status: 'work' }]);
    const [url, init] = outside.mock.calls[0];
    expect([url, JSON.parse(init.body)]).toEqual(['https://vyompos.in/api/licence/feedback', expect.objectContaining({ key: 'POS-1', deviceId: page.localStorage.getItem('phone-id'), open: [] })]);
    expect((await (await page.fetch('/api/about')).json()).version).toBe('3.3.0');
  });
});
