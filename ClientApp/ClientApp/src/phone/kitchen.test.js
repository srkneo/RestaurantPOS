import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';

const KITCHEN = '/api/phone/kitchen';
async function openKitchen() {
  const shop = await openShop();
  shop.good('PUT', KITCHEN, { on: true });
  const list = () => shop.good('GET', KITCHEN).orders;
  const step = (order, status, version = order.version) => shop.call('PUT', `${KITCHEN}/${order.id}`, { status, version });
  const later = (minutes) => { shop.clock.now = new Date(shop.clock.now.getTime() + minutes * 60000); };
  const statusOf = (id) => shop.good('GET', `/api/orders/${id}`).status;
  return { ...shop, list, step, later, statusOf };
}

describe.skipIf(!hasSqlite)('OFFA12 kitchen screen', () => {
  it('without a kitchen screen a paid order is done at once, as before', async () => {
    const shop = await openShop();
    const paid = shop.payAll(shop.bill()).body;
    expect(shop.good('GET', `/api/orders/${paid.orderId}`).status).toBe('Completed');
    expect(shop.good('GET', '/api/me/capabilities').capabilities).not.toContain('kitchen-screen');
  });

  it('a paid order waits for the kitchen: start, ready, given', async () => {
    const k = await openKitchen();
    expect(k.good('GET', '/api/me/capabilities').capabilities).toContain('kitchen-screen');
    const paid = k.payAll(k.bill()).body;
    k.later(3);
    const [order] = k.list();
    expect(order).toMatchObject({ id: paid.orderId, status: 'Received', settled: true, seconds: 180 });
    expect(k.step(order, 'Preparing')).toMatchObject({ status: 200, body: { token: order.token, status: 'Preparing' } });
    expect(k.step(k.list()[0], 'Ready').status).toBe(200);
    expect(k.statusOf(order.id)).toBe('Ready');
    expect(k.step(k.list()[0], 'Completed').status).toBe(200);
    expect(k.statusOf(order.id)).toBe('Completed');
    expect(k.list()).toEqual([]);
  });

  it('an order that is ready first is done with the payment, and cannot be given before it (negative)', async () => {
    const k = await openKitchen();
    const bill = k.bill();
    k.step(k.list()[0], 'Ready');
    expect(k.list()[0].settled).toBe(false);
    expect(k.step(k.list()[0], 'Completed')).toMatchObject({ status: 400, body: { message: 'This order is not paid yet.' } });
    k.payAll(bill);
    expect(k.statusOf(bill.orderId)).toBe('Completed');
  });

  it('no price, customer or bill goes to the kitchen', async () => {
    const k = await openKitchen();
    k.good('POST', '/api/orders', { orderType: 'Takeaway', customerName: 'Meena Patel', customerPhone: '9876543210', items: [{ menuItemId: k.chai.id, quantity: 2, note: 'less sugar' }] });
    const answer = k.good('GET', KITCHEN);
    expect(Object.keys(answer.orders[0]).sort()).toEqual(['called', 'id', 'items', 'seconds', 'settled', 'status', 'table', 'token', 'version']);
    expect(answer.orders[0].items).toEqual([{ name: 'Masala Chai', options: null, includes: null, quantity: 2, note: 'less sugar', round: 1, station: null }]);
    expect(JSON.stringify(answer)).not.toMatch(/Meena|98765|price|total/i);
  });

  it('more dishes bring a ready order back to the kitchen as a new round', async () => {
    const k = await openKitchen();
    const { orderId } = k.order();
    k.step(k.list()[0], 'Ready');
    const { version } = k.good('GET', `/api/orders/${orderId}`);
    k.good('POST', `/api/orders/${orderId}/add-items`, { version, items: [{ menuItemId: k.chai.id, quantity: 1 }] });
    const [order] = k.list();
    expect(order.status).not.toBe('Ready');
    expect(order.items.map((i) => i.round)).toEqual([1, 1, 2]);
  });

  it('an order changed at the counter is not marked by an old screen, and wrong steps are refused (negative)', async () => {
    const k = await openKitchen();
    k.order();
    const [order] = k.list();
    expect(k.step(order, 'Ready', order.version + 1).status).toBe(409);
    ['Received', 'Completed', 'Cancelled', undefined].forEach((status) => expect([status, k.step(order, status).status]).toEqual([status, 400]));
    expect(k.step({ id: 999, version: 1 }, 'Ready').status).toBe(404);
    k.good('PUT', KITCHEN, { on: false });
    expect(k.step(order, 'Ready')).toMatchObject({ status: 400, body: { message: 'The kitchen screen is turned off.' } });
    expect(k.errors).toEqual([]);
  });

  it('a ready order leaves the screen after 15 minutes, a cancelled one and one of yesterday at once', async () => {
    const k = await openKitchen();
    k.order();
    k.step(k.list()[0], 'Ready');
    k.later(14);
    expect(k.list()).toHaveLength(1);
    k.later(2);
    expect(k.list()).toEqual([]);
    k.order();
    k.later(24 * 60);
    expect(k.list()).toEqual([]);
  });

  it('turning it off finishes the paid orders and leaves the others open', async () => {
    const k = await openKitchen();
    const paid = k.payAll(k.bill()).body.orderId;
    const open = k.order().orderId;
    k.good('PUT', KITCHEN, { on: false });
    expect([k.statusOf(paid), k.statusOf(open)]).toEqual(['Completed', 'Received']);
  });

  it('a shop carried to a new phone starts without a kitchen screen', async () => {
    const k = await openKitchen();
    const { db } = k;
    const engine = createEngine(await carryOver(db, 'move'));
    expect(engine.handle({ method: 'GET', url: KITCHEN }).body.on).toBe(false);
  });

  it('the button Order handed over finishes a paid order, not an unpaid or cancelled one (negative)', async () => {
    const k = await openKitchen();
    const paid = k.payAll(k.bill()).body.orderId;
    expect(k.call('POST', `/api/orders/${paid}/done`)).toMatchObject({ status: 200, body: { done: true } });
    expect(k.statusOf(paid)).toBe('Completed');
    expect(k.call('POST', `/api/orders/${paid}/done`).status).toBe(200);
    const { orderId, version } = k.order();
    expect(k.call('POST', `/api/orders/${orderId}/done`)).toMatchObject({ status: 409, body: { message: 'Take the payment first.' } });
    k.good('POST', `/api/orders/${orderId}/cancel`, { version, reason: 'Guest left' });
    expect(k.call('POST', `/api/orders/${orderId}/done`)).toMatchObject({ status: 409, body: { message: 'This order is cancelled.' } });
    expect(k.call('POST', '/api/orders/999/done').status).toBe(404);
  });

  it('60 orders in an hour stay in the order they came', async () => {
    const k = await openKitchen();
    const ids = Array.from({ length: 60 }, () => { k.later(1); return k.order().orderId; });
    expect(k.list().map((o) => o.id)).toEqual(ids);
  });

  it('OFFA16c: a ready token is called again, not before it is ready and not twice at once (negative)', async () => {
    const k = await openKitchen();
    k.bill();
    expect(k.step(k.list()[0], 'Call')).toMatchObject({ status: 409, body: { message: 'Only a ready token can be called.' } });
    k.step(k.list()[0], 'Ready');
    expect(k.list()[0].called).toBeNull();
    expect(k.step(k.list()[0], 'Call')).toMatchObject({ status: 200, body: { status: 'Ready' } });
    expect(k.list()[0].called).toBe(k.clock.now.toISOString());
    expect(k.step(k.list()[0], 'Call').status).toBe(429);
  });

  it('OFFA16c: the minutes and the voice of the settings page count', async () => {
    const k = await openKitchen();
    k.good('PUT', '/api/admin/settings', { ...k.good('GET', '/api/admin/settings'), readyTokenMinutes: 5, lateAfterMinutes: 20, tokenSound: 'chime', tokenVoiceLanguage: 'gu' });
    expect(k.good('GET', KITCHEN)).toMatchObject({ lateAfter: 20, sound: 'chime', voice: 'gu', stations: [] });
    k.bill();
    k.step(k.list()[0], 'Ready');
    k.later(4);
    expect(k.list()).toHaveLength(1);
    k.later(1);
    expect(k.list()).toHaveLength(0);
  });
});
