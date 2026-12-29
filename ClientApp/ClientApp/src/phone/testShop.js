// A small tea stall on the phone, for the tests.
import { createEngine } from './engine.js';
import { insert, save, TABLES } from './store.js';
import { openTestDb } from './testDb.js';

export const GSTIN = '24AAACC1206D1ZM';
export async function openShop({ at = '2026-12-28T10:00:00Z', gst = true, qr } = {}) {
  const db = await openTestDb();
  const clock = { now: new Date(at) };
  const errors = [];
  const engine = createEngine(db, { clock: () => clock.now, report: (e) => errors.push(e), qr });
  const call = (method, url, body) => engine.handle({ method, url, body });
  const good = (method, url, body) => {
    const answer = call(method, url, body);
    if (answer.status >= 300) throw new Error(`${method} ${url}: ${answer.status} ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  good('PUT', '/api/admin/store', { restaurantName: 'Phone Chai', gstin: gst ? GSTIN : null });
  good('PUT', '/api/admin/billing-settings', { taxMode: gst ? 'Regular' : 'None', pricesIncludeTax: true, billPrefix: 'INV', upiId: 'chai@upi', upiName: 'Chai', paperWidth: 58, printLanguage: 'en' });
  const tea = good('POST', '/api/admin/menu/categories', { name: 'Tea', sortOrder: 50 });
  const dish = (name, price, more) => good('POST', '/api/admin/menu/items', { name, price, categoryId: tea.id, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 0, ...more });
  const chai = dish('Masala Chai', 20);
  const vada = dish('Vada Pav', 35);
  const order = (items = [{ menuItemId: chai.id, quantity: 1 }, { menuItemId: vada.id, quantity: 1 }], more) => good('POST', '/api/orders', { orderType: 'Takeaway', items, ...more });
  const bill = (body = {}, items) => good('POST', `/api/orders/${order(items).orderId}/bill`, body);
  const payAll = (b, more) => call('POST', `/api/bills/${b.id}/payments`, { method: 'Cash', amount: b.amountDue, tendered: b.amountDue, version: b.version, ...more });
  return { db, engine, clock, errors, call, good, tea, dish, chai, vada, order, bill, payAll };
}

// What Android does with a file (ShopFile.kt): the whole database, with the word "importing" in it. The engine of the new phone does the rest.
export async function carryOver(from, kind) {
  const db = await openTestDb();
  Object.entries(TABLES).forEach(([name, columns]) => {
    db.run(`CREATE TABLE ${name} (${columns})`);
    from.all(`SELECT * FROM ${name}`).forEach((row) => insert(db, name, row));
  });
  save(db, 'importing', { kind, madeAt: '2026-12-28T10:30:00Z' });
  return db;
}
