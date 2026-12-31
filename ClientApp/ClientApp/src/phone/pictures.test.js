import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { carryOver, openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-pictures.json';

const jpg = (size = 50) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 3, 1)]).toString('base64');

describe.skipIf(!hasSqlite)('OFFA7c and OFFA7d combos, photos and the logo', () => {
  it("gives the server's answer to every step, wrong entries too", async () => {
    sameAsServer(await emptyShop('2026-12-29T04:04:00Z'), server.steps);
  });

  it('the menu says which dish has a photo, with a new number for each new photo', async () => {
    const shop = await openShop();
    const url = `/api/admin/menu/items/${shop.chai.id}/photo`;
    const versionOf = (list) => shop.good('GET', list).find((i) => i.id === shop.chai.id).photoVersion;
    expect(versionOf('/api/menuitems')).toBeNull();
    const first = shop.good('PUT', url, { file: jpg() }).photoVersion;
    const second = shop.good('PUT', url, { file: jpg(60) }).photoVersion; // in the same moment
    expect(second).toBeGreaterThan(first);
    expect([versionOf('/api/menuitems'), versionOf('/api/admin/menu/items')]).toEqual([second, second]);
    expect(shop.good('GET', `/api/menu/items/${shop.chai.id}/photo`)).toEqual({ image: jpg(60), type: 'image/jpeg' });
    expect(shop.good('PUT', `/api/admin/menu/items/${shop.chai.id}/favorite`, { isFavorite: true }).isFavorite).toBe(true);
    expect(versionOf('/api/menuitems')).toBe(second);
  });

  it('an SVG, a page, nothing and rubbish are refused and leave the old picture (negative)', async () => {
    const shop = await openShop();
    const url = `/api/admin/menu/items/${shop.chai.id}/photo`;
    shop.good('PUT', url, { file: jpg() });
    const wrong = [btoa('<svg onload=alert(1)>'), btoa('RIFF1234WAVE'), '', null, undefined, 7, { a: 1 }];
    wrong.forEach((file) => expect([file, shop.call('PUT', url, { file }).status]).toEqual([file, 400]));
    wrong.forEach((file) => expect([file, shop.call('POST', '/api/admin/store/logo', { file }).status]).toEqual([file, 400]));
    expect(shop.good('GET', `/api/menu/items/${shop.chai.id}/photo`).image).toBe(jpg());
    expect(shop.errors).toEqual([]);
  });

  it('the logo is printed only when it is there and turned on', async () => {
    const shop = await openShop();
    const settings = () => shop.good('GET', '/api/admin/billing-settings');
    const prints = () => shop.good('GET', '/api/print-settings').logoOnBill;
    shop.good('PUT', '/api/admin/billing-settings', { ...settings(), logoOnBill: true });
    expect([settings().logoOnBill, prints()]).toEqual([true, false]);
    shop.call('POST', '/api/admin/store/logo', { file: jpg() });
    expect(prints()).toBe(true);
    shop.good('PUT', '/api/admin/billing-settings', { ...settings(), logoOnBill: false });
    expect(prints()).toBe(false);
  });

  it('pictures and combos come along to a new phone; a deleted dish takes its photo with it', async () => {
    const shop = await openShop();
    shop.call('POST', '/api/admin/store/logo', { file: jpg(70) });
    [shop.chai, shop.vada].forEach((d) => shop.good('PUT', `/api/admin/menu/items/${d.id}/photo`, { file: jpg() }));
    const meal = shop.dish('Meal', 50);
    shop.good('PUT', `/api/admin/menu/items/${meal.id}/combo`, { parts: [{ partItemId: shop.chai.id, quantity: 2 }] });
    expect(shop.call('DELETE', `/api/admin/menu/items/${shop.vada.id}`).status).toBe(204);
    expect(shop.db.all('SELECT id FROM picture ORDER BY id').map((p) => p.id)).toEqual([0, shop.chai.id]);
    const moved = createEngine(await carryOver(shop.db, 'move'), { clock: () => shop.clock.now });
    expect(moved.handle({ url: '/api/store/logo' }).body.image).toBe(jpg(70));
    expect(moved.handle({ url: '/api/menuitems' }).body.find((i) => i.id === meal.id).includes).toBe('2 x Masala Chai');
  });

  it('dishes and categories stand in the order of the alphabet, small letters too', async () => {
    const shop = await openShop();
    ['zeera', 'Aloo', 'banana'].forEach((n) => { shop.dish(n, 5); shop.good('POST', '/api/admin/menu/categories', { name: n, sortOrder: 90 }); });
    expect(shop.good('GET', '/api/menuitems').map((i) => i.name)).toEqual(['Aloo', 'banana', 'Masala Chai', 'Vada Pav', 'zeera']);
    expect(shop.good('GET', '/api/admin/menu/categories').map((c) => c.name).slice(-3)).toEqual(['Aloo', 'banana', 'zeera']);
  });

  it('the kitchen screen shows what is in a combo', async () => {
    const shop = await openShop();
    shop.good('PUT', '/api/phone/kitchen', { on: true });
    shop.good('PUT', `/api/admin/menu/items/${shop.vada.id}/combo`, { parts: [{ partItemId: shop.chai.id, quantity: 1 }] });
    shop.order([{ menuItemId: shop.vada.id, quantity: 1 }]);
    expect(shop.good('GET', '/api/phone/kitchen').orders[0].items[0].includes).toBe('1 x Masala Chai');
  });

  it('OFFA20a a photo of Pixabay is kept with the name of its maker, until an own photo comes', async () => {
    const shop = await openShop();
    const url = `/api/admin/menu/items/${shop.chai.id}/photo`;
    const credit = () => { const { photoCredit, photoCreditUrl } = shop.good('GET', '/api/admin/menu/items').find((i) => i.id === shop.chai.id); return [photoCredit, photoCreditUrl]; };
    const picked = { file: jpg(), credit: 'Image by Priya on Pixabay', creditUrl: 'https://pixabay.com/photos/chai-55/' };
    expect(shop.good('POST', `${url}/pixabay`, picked)).toMatchObject({ menuItemId: shop.chai.id, credit: picked.credit, creditUrl: picked.creditUrl, photoVersion: expect.any(Number) });
    expect(credit()).toEqual([picked.credit, picked.creditUrl]);
    shop.good('PUT', url, { file: jpg(60) });
    expect(credit()).toEqual([null, null]);
    [[`${url}/pixabay`, {}, 400], [`${url}/pixabay`, { file: btoa('<svg onload=alert(1)>') }, 400], ['/api/admin/menu/items/999/photo/pixabay', picked, 404]].forEach(([to, body, status]) => expect(shop.call('POST', to, body).status).toBe(status));
    ['', '?q=a', `?q=${'x'.repeat(61)}`].forEach((q) => expect(shop.call('GET', `/api/admin/menu/photo-search${q}`).status).toBe(400));
  });
});
