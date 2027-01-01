import { describe, expect, it } from 'vitest';
import { hasSqlite } from '../testDb.js';
import { emptyShop, sameAsServer } from '../testReplay.js';
import { save } from '../store.js';
import { createEngine, memorySession } from '../engine.js';
import server from '../server-grocery.json';
import server2 from '../server-grocery-2.json';
import server3 from '../server-grocery-3.json';
import server4 from '../server-grocery-4.json';

const grocery = async (at = '2026-12-29T07:30:00Z') => {
  const shop = await emptyShop(at);
  shop.db.run("UPDATE setting SET value = replace(value, '\"chai@upi\"', 'null') WHERE key = 'billing'");
  save(shop.db, 'set-up', { type: 'grocery', mobile: '9825012345', at });
  return shop;
};

describe.skipIf(!hasSqlite)('OFFA19a the grocery counter', () => {
  it("gives the server's answer to every step, wrong entries too", async () => {
    sameAsServer(await grocery(), server.steps);
  });

  it('OFFA19b the same for supplier bills, expiry, wastage, returns and reports', async () => {
    sameAsServer(await grocery(), server2.steps);
  });

  it('OFFA19c the same for purchase orders, stock takes and khata reminders', async () => {
    sameAsServer(await grocery('2026-12-31T01:30:00Z'), server3.steps);
  });

  it('OFFA19d the same for the starter list, a product list from Excel or CSV, and the price sheet', async () => {
    sameAsServer(await grocery('2026-12-31T01:30:00Z'), server4.steps);
  });

  const product = (shop, name = 'Salt', more = {}) => shop.good('POST', '/api/retail/products', { name, mrp: 28, sellingPrice: 25, gstRate: 5, costPrice: 20, barcodes: [], unit: 'pack', ...more });
  // The same shop with a PIN: signIn changes the person.
  async function withPin() {
    const shop = await grocery();
    save(shop.db, 'pin', { salt: 'ab', proof: 'owner-proof' });
    const session = memorySession();
    session.set(true);
    const engine = createEngine(shop.db, { clock: () => shop.clock.now, report: (e) => shop.errors.push(e), session });
    const call = (method, url, body) => engine.handle({ method, url, body });
    const good = (method, url, body) => { const a = call(method, url, body); if (a.status >= 300) throw new Error(`${method} ${url}: ${a.status} ${JSON.stringify(a.body)}`); return a.body; };
    return { ...shop, session, call, good };
  }
  const signIn = (shop, role, name) => { const id = shop.db.all('SELECT id FROM person WHERE name = ?', [name])[0]?.id ?? (shop.db.run('INSERT INTO person (name, role, active, proof) VALUES (?, ?, 1, ?)', [name, role, `${name}-proof`]), shop.db.all('SELECT MAX(id) AS id FROM person')[0].id); shop.session.set(id); return id; };

  it('OFFA19c lets a cashier count without seeing the stock, and not start, post or order (negative)', async () => {
    const shop = await withPin();
    const salt = product(shop);
    shop.good('POST', `/api/retail/stock/${salt.id}/count`, { counted: 9 });
    const take = shop.good('POST', '/api/retail/stock-takes', {});
    signIn(shop, 'cashier', 'Meena');
    expect(shop.good('GET', `/api/retail/stock-takes/${take.id}/missing`)).toEqual([{ productId: salt.id, name: 'Salt', localName: null, unit: 'pack', onHand: null }]);
    shop.good('POST', `/api/retail/stock-takes/${take.id}/scan`, { productId: salt.id, quantity: 7 });
    expect(shop.good('GET', '/api/retail/stock-takes/current')).toMatchObject({ counted: 1, more: 0, less: 0, shortValue: 0, lines: [{ counted: 7, before: null, difference: null, value: null }] });
    [['POST', '/api/retail/stock-takes'], ['POST', `/api/retail/stock-takes/${take.id}/post`], ['GET', '/api/retail/stock-takes'], ['POST', '/api/retail/purchase-orders'], ['GET', '/api/retail/khata/reminders']]
      .forEach(([method, url]) => expect(shop.call(method, url, {}).status, url).toBe(403));
    shop.session.set(true);
    expect(shop.good('POST', `/api/retail/stock-takes/${take.id}/post`, {})).toMatchObject({ status: 'posted', less: 1, shortValue: 40 });
    expect(shop.good('GET', '/api/retail/stock')[0].onHand).toBe(7);
  });

  it('numbers the bills without a gap, and from 1 again on 1 April', async () => {
    const shop = await grocery('2027-03-31T15:00:00Z');
    const salt = product(shop);
    const sell = (more) => shop.call('POST', '/api/retail/sales', { lines: [{ productId: salt.id, quantity: 1 }], cash: 25, ...more });
    expect([sell(), sell({ cash: 1 }), sell()].map((a) => a.body.billNo ?? a.status)).toEqual(['INV/26-27/1', 400, 'INV/26-27/2']);
    shop.clock.now = new Date('2027-03-31T22:00:00Z'); // 3:30 in the night of 1 April: still the day before
    expect(sell().body.billNo).toBe('INV/26-27/3');
    shop.clock.now = new Date('2027-03-31T23:00:00Z');
    expect(sell().body.billNo).toBe('INV/27-28/1');
  });

  it('a cashier sells, sees no cost price and needs a manager PIN to take something off when the owner wants it', async () => {
    const shop = await withPin();
    const salt = product(shop);
    shop.good('PUT', '/api/retail/settings', { voidPinRequired: true });
    const held = shop.good('POST', '/api/retail/sales', { lines: [{ productId: salt.id, quantity: 2 }], hold: true });
    signIn(shop, 'cashier', 'Ravi');
    expect(shop.good('GET', '/api/retail/products')[0].costPrice).toBeNull();
    expect([['POST', '/api/retail/products'], ['GET', '/api/retail/stock'], ['PUT', '/api/retail/settings'], ['GET', '/api/retail/shifts'], ['GET', '/api/retail/price-rules']].map(([m, u]) => shop.call(m, u, {}).status)).toEqual([403, 403, 403, 403, 403]);
    const off = (more) => shop.call('POST', '/api/retail/voids', { kind: 'line', productId: salt.id, quantity: 1, amount: 25, ...more });
    expect([off().body, shop.call('DELETE', `/api/retail/sales/${held.id}`).body.code, off({ approverProof: 'x' }).body]).toEqual([{ message: 'A manager PIN is needed for this.', code: 'pin-required' }, 'pin-required', { message: 'Wrong manager PIN.', code: 'wrong-pin' }]);
    expect(off({ approverProof: 'owner-proof' }).body).toMatchObject({ name: 'Salt', userName: 'Ravi', approvedBy: 'Rec Owner' });
    expect(shop.call('DELETE', `/api/retail/sales/${held.id}`, { approverProof: 'owner-proof' }).status).toBe(204);
    expect(shop.good('GET', '/api/retail/sales/held')).toEqual([]);
    signIn(shop, 'waiter', 'Mina');
    expect(shop.call('GET', '/api/retail/products').status).toBe(403);
  });

  it('every person has an own drawer; nobody sees the one of another, the owner sees and closes all', async () => {
    const shop = await withPin();
    const salt = product(shop);
    signIn(shop, 'cashier', 'Ravi');
    const ravi = shop.good('POST', '/api/retail/shifts/open', { openingCash: 100 });
    shop.good('POST', '/api/retail/sales', { lines: [{ productId: salt.id, quantity: 4 }], cash: 200 });
    shop.good('POST', '/api/expenses', { category: 'Milk', amount: 30, paidFrom: 'Till' });
    expect(shop.good('GET', '/api/retail/shifts/current').shift).toMatchObject({ bills: 1, cashSales: 100, cashOut: 30, expectedCash: 170 });
    signIn(shop, 'cashier', 'Asha');
    expect(shop.good('GET', '/api/retail/shifts/current').shift).toBeNull();
    expect(shop.call('GET', `/api/retail/shifts/${ravi.id}/report`).status).toBe(403);
    expect(shop.call('POST', '/api/expenses', { category: 'Milk', amount: 30, paidFrom: 'Till' }).body.message).toBe('Open a till shift first, or choose paid from elsewhere.');
    shop.session.set(true);
    expect(shop.good('GET', '/api/retail/shifts')).toMatchObject([{ userName: 'Ravi', closedAt: null }]);
    expect(shop.good('POST', `/api/retail/shifts/${ravi.id}/close`, { counts: { 100: 1, 50: 1, 20: 1 } })).toMatchObject({ kind: 'Z', difference: 0, closedBy: 'Rec Owner' });
  });

  it('a shop that moved to another phone sells nothing here, but can still be read (negative)', async () => {
    const shop = await grocery();
    const salt = product(shop);
    shop.good('POST', '/api/phone/moved');
    expect(shop.call('POST', '/api/retail/sales', { lines: [{ productId: salt.id, quantity: 1 }], cash: 25 }).status).toBeGreaterThanOrEqual(400);
    expect(shop.call('POST', '/api/retail/shifts/open', { openingCash: 0 }).status).toBeGreaterThanOrEqual(400);
    expect(shop.good('GET', '/api/retail/products')).toHaveLength(1);
  });

  it('only a grocery shop has the counter in its menu', async () => {
    const shop = await grocery();
    expect(shop.good('GET', '/api/me/capabilities').capabilities).toEqual(['simple-counter', 'shifts', 'expenses', 'retail']);
    save(shop.db, 'set-up', { type: 'tea-stall' });
    expect(shop.good('GET', '/api/me/capabilities').capabilities).not.toContain('retail');
  });
});
