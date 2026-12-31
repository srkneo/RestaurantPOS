import { describe, expect, it } from 'vitest';
import { describeDetails } from '../admin/activityDetails.js';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { save } from './store.js';

const SALT = 'ab'.repeat(16);
const [OWNER, MANAGER, CASHIER] = ['12', '34', '56'].map((k) => k.repeat(32));
describe.skipIf(!hasSqlite)('OFFA17 activity log', () => {
  async function open() {
    const shop = await openShop();
    save(shop.db, 'set-up', { type: 'cafe' });
    shop.good('PUT', '/api/phone/pin', { salt: SALT, proof: OWNER });
    const as = (proof) => { shop.call('POST', '/api/auth/logout'); shop.good('POST', '/api/phone/unlock', { proof }); };
    const lines = (query = '') => shop.good('GET', `/api/admin/audit${query}`).map((r) => [r.by, r.action, r.entityType, describeDetails(r.details)]);
    return { ...shop, as, lines };
  }

  it('says who changed a dish, a table, a setting and the staff, from what to what', async () => {
    const t = await open();
    expect(t.lines()).toEqual([]);
    const dish = t.good('GET', '/api/admin/menu/items')[0];
    t.good('PUT', `/api/admin/menu/items/${dish.id}`, { ...dish, price: 25.5 });
    t.good('PUT', `/api/admin/menu/items/${dish.id}`, { ...dish, price: 25.5 });
    t.good('POST', '/api/admin/menu/categories', { name: 'Snacks', sortOrder: 2 });
    t.good('POST', '/api/admin/tables', { tableNumber: '7' });
    t.good('PUT', '/api/admin/settings', { ...t.good('GET', '/api/admin/settings'), packingCharge: 5 });
    t.good('PUT', '/api/admin/discount-limit', { cashierMaxDiscountPercent: 10 });
    const ravi = t.good('POST', '/api/phone/staff', { name: 'Ravi', role: 'cashier', salt: SALT, proof: CASHIER });
    t.good('PUT', `/api/phone/staff/${ravi.id}`, { name: 'Ravi', role: 'manager', salt: SALT, proof: MANAGER });
    t.as(MANAGER);
    t.good('DELETE', `/api/admin/menu/items/${dish.id}`);
    t.as(OWNER);
    expect(t.lines()).toEqual([
      ['Ravi', 'Deleted', 'MenuItem', 'IsAvailable: true → false; IsDeleted: false → true'],
      ['Owner', 'Changed', 'AppUser', 'Role: cashier → manager; Pin: old → new'],
      ['Owner', 'Created', 'AppUser', 'DisplayName: Ravi; Role: cashier; IsActive: true; Pin: new'],
      ['Owner', 'Changed', 'Outlet', 'CashierMaxDiscountPercent: 10'],
      ['Owner', 'Changed', 'Outlet', expect.stringContaining('Packing charge: 5')],
      ['Owner', 'Created', 'RestaurantTable', 'TableNumber: 7; SortOrder: 0; IsActive: true'],
      ['Owner', 'Created', 'MenuCategory', 'Name: Snacks; SortOrder: 2; IsActive: true'],
      ['Owner', 'Changed', 'MenuItem', `Price: ${dish.price} → 25.5`],
    ]);
    expect(JSON.stringify(t.good('GET', '/api/admin/audit'))).not.toMatch(/3434|5656/);
  });

  it('a sale is not in it; a void, a cancelled order and what a manager allowed are', async () => {
    const t = await open();
    t.good('POST', '/api/phone/staff', { name: 'Ravi', role: 'cashier', salt: SALT, proof: CASHIER });
    t.good('PUT', '/api/admin/discount-limit', { cashierMaxDiscountPercent: 10 });
    const before = t.lines().length;
    t.as(CASHIER);
    t.payAll(t.bill());
    const bill = t.bill();
    t.good('POST', `/api/bills/${bill.id}/void`, { reason: 'Wrong table', version: bill.version, approverProof: OWNER });
    const { orderId } = t.order();
    t.good('POST', `/api/orders/${orderId}/cancel`, { reason: 'Guest left', version: 1 });
    t.good('POST', `/api/orders/${t.order().orderId}/bill`, { discountPercent: 20, approverProof: OWNER });
    t.good('POST', '/api/approvals', { action: 'reprint', billId: bill.id, approverProof: OWNER });
    expect(t.call('GET', '/api/admin/audit').status).toBe(403);
    t.as(OWNER);
    const list = t.lines();
    expect(list.slice(0, list.length - before)).toEqual([
      ['Ravi', 'Approve', 'Bill', 'reprint approved by Owner'],
      ['Ravi', 'Approve', 'KitchenOrder', 'Discount of 20% (cashier limit 10%) allowed by Owner'],
      ['Ravi', 'Cancelled', 'KitchenOrder', 'CancelReason: Guest left'],
      ['Ravi', 'Changed', 'Bill', 'VoidReason: Wrong table; VoidApprovedBy: Owner'],
    ]);
    expect(t.lines('?type=Bill')).toHaveLength(2);
    expect(t.lines('?take=1')).toHaveLength(1);
    expect(t.good('GET', '/api/admin/audit?type=Bill')[1].entityId).toBe(bill.invoiceNumber);
  });

  it('a refused change is not in it, and it keeps the newest 5,000 (negative)', async () => {
    const t = await open();
    expect(t.call('POST', '/api/admin/menu/categories', { name: '' }).status).toBe(400);
    expect(t.lines()).toEqual([]);
    t.db.tx(() => { for (let n = 1; n < 5400; n += 1) t.db.run("INSERT INTO audit (at, who, action, type, details) VALUES ('x', 'x', 'x', 'x', '{}')"); });
    t.good('POST', '/api/admin/menu/categories', { name: 'Snacks', sortOrder: 2 });
    expect(t.db.all('SELECT COUNT(*) AS n FROM audit')[0].n).toBe(5000);
    expect(t.lines('?take=1')).toEqual([['Owner', 'Created', 'MenuCategory', 'Name: Snacks; SortOrder: 2; IsActive: true']]);
  });

  it('a shop that already sells gets the log', async () => {
    const shop = await openShop();
    shop.db.run('DROP TABLE audit');
    shop.db.run('DROP TABLE person');
    const again = createEngine(shop.db, { clock: () => shop.clock.now });
    expect(again.handle({ url: '/api/admin/audit' }).body).toEqual([]);
  });
});
