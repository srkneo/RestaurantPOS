import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-options.json';

const size = (name, price, more) => ({ id: null, name, price, isAvailable: true, ...more });

describe.skipIf(!hasSqlite)('OFFA7a sizes, extras, add-on groups and dishes by weight', () => {
  it("gives the server's answer to every step, wrong entries too", async () => {
    sameAsServer(await emptyShop('2026-12-29T03:24:00Z'), server.steps);
  });

  it('a wrong list changes nothing (negative)', async () => {
    const shop = await openShop();
    const url = `/api/admin/menu/items/${shop.chai.id}/options`;
    const saved = shop.good('PUT', url, { variants: [size('Half', 12), size('Full', 20)], addOns: [size('Ginger', 5)] });
    expect(shop.call('PUT', url, { variants: [size('Half', 'x')], addOns: [] }).status).toBe(400);
    expect(shop.good('GET', url)).toEqual(saved);
    expect(shop.good('PUT', url, { variants: [size('Half', 1.1)], addOns: [size('Ginger', 0.29)] }).variants[0].price).toBe(1.1);
    expect(shop.errors).toEqual([]);
  });

  it('two dishes with the same group keep their own sizes, and a size of another dish is refused (negative)', async () => {
    const shop = await openShop();
    const sizesOf = (dish) => shop.good('PUT', `/api/admin/menu/items/${dish.id}/options`, { variants: [size('Half', 10), size('Full', 18)], addOns: [] }).variants;
    const [chai, vada] = [sizesOf(shop.chai), sizesOf(shop.vada)];
    expect(shop.call('POST', '/api/orders', { orderType: 'Takeaway', items: [{ menuItemId: shop.chai.id, quantity: 1, variantId: vada[0].id }] })).toMatchObject({ status: 400, body: { message: 'Choose a size for Masala Chai.' } });
    const { id } = shop.good('GET', `/api/orders/${shop.order([{ menuItemId: shop.chai.id, quantity: 2, variantId: chai[1].id }]).orderId}`);
    expect(shop.good('GET', `/api/orders/${id}`).items[0]).toMatchObject({ itemName: 'Masala Chai (Full)', unitPrice: 18, variantId: chai[1].id });
  });

  it('the kitchen screen and the bill show what was chosen', async () => {
    const shop = await openShop();
    shop.good('PUT', '/api/phone/kitchen', { on: true });
    const { addOns } = shop.good('PUT', `/api/admin/menu/items/${shop.chai.id}/options`, { variants: [], addOns: [size('Extra ginger', 5), size('Less sugar', 0)] });
    const bill = shop.bill({}, [{ menuItemId: shop.chai.id, quantity: 1, addOnIds: addOns.map((a) => a.id) }]);
    expect(shop.good('GET', '/api/phone/kitchen').orders[0].items[0]).toMatchObject({ name: 'Masala Chai', options: 'Extra ginger (+5.00), Less sugar' });
    expect(bill.lines[0]).toMatchObject({ itemName: 'Masala Chai + Extra ginger (+5.00), Less sugar', unitPrice: 25 });
    expect(bill.lines[0].itemName.length).toBeLessThanOrEqual(100);
  });

  it('sizes, extras and groups come along to a new phone, and an updated shop keeps its old bills', async () => {
    const shop = await openShop();
    shop.good('PUT', `/api/admin/menu/items/${shop.chai.id}/options`, { variants: [size('Half', 12)], addOns: [size('Ginger', 5)] });
    const crust = shop.good('POST', '/api/admin/menu/addon-groups', { name: 'Cup', minChoices: 0, maxChoices: 1, choices: [size('Kulhad', 5)] });
    shop.good('PUT', `/api/admin/menu/items/${shop.chai.id}/addon-groups`, { groupIds: [crust.id] });
    const menu = shop.good('GET', '/api/menuitems');
    const moved = createEngine(await carryOver(shop.db, 'move'), { clock: () => shop.clock.now });
    expect(moved.handle({ url: '/api/menuitems' }).body).toEqual(menu);
    // An add-on made on the new phone never takes a number that is used.
    const next = moved.handle({ method: 'POST', url: '/api/admin/menu/addon-groups', body: { name: 'Lid', minChoices: 0, maxChoices: 1, choices: [size('Paper', 1)] } }).body;
    expect(next.choices[0].id).toBeGreaterThan(crust.choices[0].id);

    const old = await openShop();
    const bill = old.bill();
    ['size_id', 'extra_ids', 'choice_ids', 'options', 'grams'].forEach((c) => old.db.run(`ALTER TABLE order_item DROP COLUMN ${c}`));
    old.db.run('ALTER TABLE bill_line DROP COLUMN options');
    old.db.run('ALTER TABLE item DROP COLUMN unit');
    ['item_option', 'choice_group', 'item_group'].forEach((t) => old.db.run(`DROP TABLE ${t}`));
    const again = createEngine(old.db, { clock: () => old.clock.now });
    expect(again.handle({ url: `/api/bills/${bill.id}` }).body).toEqual(bill);
    expect(again.handle({ url: '/api/menuitems' }).body[0].sellUnit).toBe('piece');
  });
});
