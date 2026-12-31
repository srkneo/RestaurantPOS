import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine, memorySession } from './engine.js';
import { installPhone } from './install.js';
import { proofOf } from './pin.js';
import rights from './rights.json';

const SALT = 'ab'.repeat(16);
const PIN = { owner: '12'.repeat(32), manager: '34'.repeat(32), cashier: '56'.repeat(32), waiter: '78'.repeat(32) };
const WRONG = 'ff'.repeat(32);

describe('OFFA17 rights.json', () => {
  const routes = [...['engine.js', 'grocery/routes.js'].map((f) => readFileSync(path.resolve(process.cwd(), 'src/phone', f), 'utf8')).join('\n').matchAll(/^ {2}\['(GET|POST|PUT|DELETE)', '([^']+)'/gm)].map((m) => `${m[1]} ${m[2]}`);
  const listed = [...rights.everybody, ...rights.till, ...rights.manager];
  it('names only addresses of the engine, each once', () => {
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed.filter((a) => !routes.includes(a))).toEqual([]);
  });
  it('every address without a line is for the owner only: a new one must be decided', () => {
    const owner = /^(GET|PUT|POST|DELETE) \/api\/(admin\/(settings|store|billing-settings|review-link|feedback-setting|discount-limit|approval-rules|audit|shop-printer)|phone|licence|advance-orders\/settings|dues\/settings)/;
    expect(routes.filter((a) => !listed.includes(a) && !owner.test(a))).toEqual([]);
  });
});

describe.skipIf(!hasSqlite)('OFFA17 the people who work with the phone', () => {
  // The shop with a PIN; as('cashier') locks the app and opens it with that PIN.
  async function openTeam() {
    const shop = await openShop();
    const session = memorySession();
    const engine = createEngine(shop.db, { clock: () => shop.clock.now, report: (e) => shop.errors.push(e), session });
    const call = (method, url, body) => engine.handle({ method, url, body });
    const good = (method, url, body) => { const a = call(method, url, body); if (a.status >= 300) throw new Error(`${method} ${url}: ${a.status} ${JSON.stringify(a.body)}`); return a.body; };
    good('PUT', '/api/phone/pin', { salt: SALT, proof: PIN.owner });
    const people = Object.fromEntries(['manager', 'cashier', 'waiter'].map((role) => [role, good('POST', '/api/phone/staff', { name: ` ${role} Ravi `, role, salt: SALT, proof: PIN[role] })]));
    const unlock = (proof) => call('POST', '/api/phone/unlock', { proof });
    const as = (who) => { call('POST', '/api/auth/logout'); if (unlock(PIN[who]).status !== 200) throw new Error(who); };
    const order = (more) => good('POST', '/api/orders', { orderType: 'Takeaway', items: [{ menuItemId: shop.chai.id, quantity: 5 }], ...more });
    const bill = (body = {}) => good('POST', `/api/orders/${order().orderId}/bill`, body);
    const pay = (b) => good('POST', `/api/bills/${b.id}/payments`, { method: 'Upi', amount: b.amountDue, version: b.version });
    return { ...shop, engine, session, call, good, people, unlock, as, order, bill, pay };
  }
  const refused = (code, message, status = 403) => ({ status, body: { code, message } });
  const NEEDS = refused('pin-required', 'A manager PIN is needed for this.');

  it('each PIN opens the app for its own person, whose name is on the order and the bill', async () => {
    const t = await openTeam();
    t.as('cashier');
    expect(t.good('GET', '/api/auth/me')).toMatchObject({ displayName: 'cashier Ravi', roles: ['cashier'] });
    const bill = t.bill();
    expect(bill.cashierName).toBe('cashier Ravi');
    expect(t.good('GET', `/api/orders/${bill.orderId}`).takenBy).toBe('cashier Ravi');
    t.as('owner');
    expect(t.good('GET', '/api/auth/me')).toMatchObject({ displayName: 'Owner', roles: ['admin'] });
    expect(t.good('GET', '/api/reports/sales').staff.map((s) => s.name)).toEqual(['cashier Ravi']);
  });

  it.each([['waiter', ['GET /api/bills', 'GET /api/reports/day', 'PUT /api/admin/settings', 'GET /api/phone/staff', 'POST /api/phone/moved'], ['GET /api/orders', 'GET /api/menuitems']],
    ['cashier', ['GET /api/reports/day', 'POST /api/admin/menu/items', 'GET /api/phone/staff', 'PUT /api/phone/finger', 'PUT /api/phone/kitchen'], ['GET /api/bills', 'GET /api/dues', 'GET /api/phone/kitchen']],
    ['manager', ['PUT /api/admin/settings', 'PUT /api/admin/store', 'POST /api/phone/staff', 'PUT /api/admin/discount-limit', 'PUT /api/phone/pin'], ['GET /api/reports/day', 'GET /api/admin/menu/items']]])('a %s may do no more than online (negative)', async (role, no, yes) => {
    const t = await openTeam();
    t.as(role);
    const status = (line) => t.call(...line.split(' '), {}).status;
    expect(no.map(status)).toEqual(no.map(() => 403));
    expect(yes.map(status)).toEqual(yes.map(() => 200));
  });

  it('a cashier hands food over but does not cook (negative)', async () => {
    const t = await openTeam();
    t.as('cashier');
    const { orderId } = t.order();
    expect(t.call('PUT', `/api/orders/${orderId}/status`, { status: 'Ready' })).toEqual({ status: 403, body: null });
    expect(t.call('PUT', `/api/orders/${orderId}/status`, { status: 'Completed' }).status).toBe(200);
  });

  it('a void, a free dish and a change of the payment need the PIN of a manager from a cashier', async () => {
    const t = await openTeam();
    t.as('cashier');
    const bill = t.bill();
    const free = (more) => t.call('POST', `/api/orders/${bill.orderId}/complimentary`, { wholeOrder: true, reason: 'Birthday', ...more });
    expect(free()).toEqual(NEEDS);
    expect(free({ approverProof: PIN.cashier })).toEqual(refused('wrong-pin', 'Wrong manager PIN.'));
    expect(free({ approverProof: PIN.owner }).status).toBe(200);
    const paid = t.pay(t.bill());
    const change = (more) => t.call('POST', `/api/bills/${paid.id}/payments/${paid.payments[0].id}/method`, { method: 'Cash', version: paid.version, ...more });
    expect(change()).toEqual(NEEDS);
    const { version } = change({ approverProof: PIN.manager }).body;
    const undo = (more) => t.call('POST', `/api/bills/${paid.id}/void`, { reason: 'Wrong table', version, ...more });
    expect(undo()).toEqual(NEEDS);
    expect(undo({ approverProof: PIN.manager }).body).toMatchObject({ status: 'Void', voidApprovedBy: 'manager Ravi' });
    t.as('manager');
    const second = t.bill();
    expect(t.good('POST', `/api/bills/${second.id}/void`, { reason: 'Wrong', version: second.version }).voidApprovedBy).toBe('manager Ravi');
  });

  it('five wrong PINs close it for 15 minutes, although each call was refused (negative)', async () => {
    const t = await openTeam();
    t.as('cashier');
    const ask = (approverProof) => t.call('POST', '/api/approvals', { action: 'reprint', billId: 1, approverProof });
    for (let n = 0; n < 5; n += 1) expect(ask(WRONG).body.code).toBe('wrong-pin');
    expect(ask(PIN.manager)).toEqual(refused('too-many', 'Too many wrong PINs. Wait 15 minutes and try again.', 429));
    t.clock.now = new Date(t.clock.now.getTime() + 15 * 60000 + 1);
    expect(ask(PIN.manager)).toEqual({ status: 200, body: { approvedBy: 'manager Ravi' } });
    expect(t.call('POST', '/api/approvals', { action: 'gift', approverProof: PIN.manager }).body.message).toBe('Unknown action.');
  });

  it('a discount above the limit, too much on khata and an open item ask a cashier for the PIN, not a manager', async () => {
    const t = await openTeam();
    t.as('owner');
    expect(t.call('PUT', '/api/admin/discount-limit', { cashierMaxDiscountPercent: 101 }).status).toBe(400);
    t.good('PUT', '/api/admin/discount-limit', { cashierMaxDiscountPercent: 10 });
    t.good('PUT', '/api/admin/approval-rules', { reprintNeedsPin: false });
    t.good('PUT', '/api/dues/settings', { dueEnabled: true, maxDuePerGuest: 150 });
    const guest = t.good('POST', '/api/customers', { name: 'Meena', phone: '9876543210', consent: true });
    t.as('cashier');
    expect(t.good('GET', '/api/print-settings').reprintNeedsPin).toBe(false);
    const make = (body) => t.call('POST', `/api/orders/${t.order().orderId}/bill`, body);
    expect(make({ discountPercent: 10 }).status).toBe(201);
    expect(make({ discountPercent: 10.5 })).toEqual(NEEDS);
    expect(make({ discountAmount: 50, approverProof: PIN.manager }).status).toBe(201);
    const later = (more) => { const b = t.bill(); return t.call('POST', `/api/bills/${b.id}/due`, { customerId: guest.id, version: b.version, ...more }); };
    expect(later().status).toBe(200);
    expect(later()).toEqual(refused('pin-required', 'Meena would owe 200 rupees, more than the limit of 150 rupees. A manager PIN is needed.'));
    expect(later({ approverProof: PIN.owner }).status).toBe(200);
    const water = { orderType: 'Takeaway', items: [{ openName: 'Water', openPrice: 20, quantity: 1 }] };
    expect(t.call('POST', '/api/orders', water)).toEqual(NEEDS);
    expect(t.call('POST', '/api/orders', { ...water, approverProof: PIN.manager }).status).toBe(200);
    t.as('waiter');
    expect(t.call('POST', '/api/orders', { ...water, approverProof: PIN.manager })).toEqual(refused('not-allowed', 'Only a cashier, manager or the owner can add an open item.'));
    t.as('manager');
    expect(make({ discountPercent: 50 }).status).toBe(201);
    expect(t.call('POST', '/api/orders', water).status).toBe(200);
  });

  it('no two people have the same PIN, and wrong names and roles are refused (negative)', async () => {
    const t = await openTeam();
    t.as('owner');
    const add = (more) => t.call('POST', '/api/phone/staff', { name: 'Kiran', role: 'waiter', salt: SALT, proof: WRONG, ...more }).body.errors;
    const taken = { pin: ['Somebody else already uses this PIN. Choose a different one.'] };
    expect([add({ proof: PIN.owner }), add({ proof: PIN.cashier })]).toEqual([taken, taken]);
    expect(add({ name: ' ' })).toEqual({ name: ['Enter a name of up to 100 characters.'] });
    expect(add({ role: 'kitchen' })).toEqual({ role: ['Choose one of: admin, manager, cashier, waiter.'] });
    expect([add({ salt: 'cd'.repeat(16) }), add({ proof: undefined })]).toEqual([1, 1].map(() => ({ pin: ['Choose a PIN of 4 to 6 digits.'] })));
    expect(t.call('PUT', '/api/phone/pin', { salt: SALT, proof: PIN.waiter }).body.message).toBe(taken.pin[0]);
    expect(t.call('PUT', '/api/phone/pin', { salt: 'cd'.repeat(16), proof: WRONG }).status).toBe(400);
    expect(t.call('PUT', '/api/phone/staff/999', { name: 'A', role: 'waiter' }).status).toBe(404);
  });

  it('somebody who left is out at once, keeps the name on old bills, and the PIN is free again', async () => {
    const t = await openTeam();
    t.as('cashier');
    const bill = t.bill();
    const inside = t.session.get();
    t.as('owner');
    t.good('PUT', `/api/phone/staff/${t.people.cashier.id}`, { name: 'cashier Ravi', role: 'cashier', isActive: false });
    t.session.set(inside);
    expect(t.call('GET', '/api/orders').status).toBe(401);
    expect(t.unlock(PIN.cashier)).toMatchObject({ status: 403, body: { code: 'wrong-pin' } });
    t.as('owner');
    expect(t.good('GET', `/api/bills/${bill.id}`).cashierName).toBe('cashier Ravi');
    expect(t.good('POST', '/api/phone/staff', { name: 'New', role: 'cashier', salt: SALT, proof: PIN.cashier }).isActive).toBe(true);
    expect(t.call('PUT', `/api/phone/staff/${t.people.cashier.id}`, { name: 'cashier Ravi', role: 'cashier', isActive: true }).status).toBe(400);
  });

  it('comes along to a new phone; no PIN and no proof leaves the engine', async () => {
    const t = await openTeam();
    t.as('owner');
    expect(JSON.stringify(t.good('GET', '/api/phone/staff'))).not.toContain(PIN.cashier);
    const moved = createEngine(await carryOver(t.db, 'move'), { clock: () => t.clock.now });
    expect(moved.handle({ method: 'POST', url: '/api/phone/unlock', body: { proof: PIN.waiter } }).status).toBe(200);
    expect(moved.handle({ url: '/api/auth/me' }).body.displayName).toBe('waiter Ravi');
  });

  it('the page sends the typed PIN, the engine gets only its proof', async () => {
    const t = await openTeam();
    t.as('owner');
    t.good('PUT', `/api/phone/staff/${t.people.manager.id}`, { name: 'Boss', role: 'manager', salt: SALT, proof: await proofOf('4321', SALT) });
    const store = new Map([['phone-open', String(t.people.cashier.id)]]);
    const page = { fetch: () => { throw new Error('outside'); }, location: new URL('https://pos.phone/pos'), console, dispatchEvent() {}, sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } };
    const quiet = (sql) => () => { t.db.run(sql); return ''; };
    installPhone(page, { query: (sql, params) => JSON.stringify({ rows: t.db.all(sql, JSON.parse(params)) }), begin: quiet('BEGIN'), commit: quiet('COMMIT'), rollback: quiet('ROLLBACK') });
    const ask = async (pin) => (await page.fetch('/api/approvals', { method: 'POST', body: JSON.stringify({ pin, action: 'reprint', billId: 1 }) })).json();
    expect(await ask(' 4321 ')).toEqual({ approvedBy: 'Boss' });
    expect(await ask('1111')).toMatchObject({ code: 'wrong-pin' });
  });
});
