import { beforeEach, describe as group, expect, it } from 'vitest';
import { createEngine, memorySession } from './engine.js';
import { proofOf, isPin, newSalt } from './pin.js';
import { STARTER_MENUS } from './starterMenus.js';
import { hasSqlite, openTestDb } from './testDb.js';
import { carryOver } from './testShop.js';
import { ALL_WORDS, phoneWord } from './words.js';

const describe = group.skipIf(!hasSqlite);
const SALT = 'ab'.repeat(16);
const RIGHT = '12'.repeat(32);
const WRONG = '34'.repeat(32);
const SHOP = { name: ' Asha Tea ', type: 'tea-stall', mobile: '+91 98250-12345', salt: SALT, proof: RIGHT };

let db;
let clock;
let session;
let call;
const openApp = () => {
  session = memorySession();
  const engine = createEngine(db, { clock: () => clock.now, session });
  call = (method, url, body) => engine.handle({ method, url, body });
};
beforeEach(async () => {
  db = await openTestDb();
  clock = { now: new Date('2026-12-28T10:00:00Z') };
  openApp();
});
const unlock = (proof) => call('POST', '/api/phone/unlock', { proof });

describe('the first set-up', () => {
  it('makes the shop with its name, mobile and starter menu, and opens the app', () => {
    expect(call('GET', '/api/phone').body).toEqual({ setUp: false, locked: false, salt: null, shop: 'My shop', waitSeconds: 0, moved: false, finger: true });
    expect(call('POST', '/api/phone/setup', SHOP).status).toBe(201);
    expect(call('GET', '/api/admin/store').body).toMatchObject({ restaurantName: 'Asha Tea', phone: '9825012345' });
    expect(call('GET', '/api/menuitems').body.map((i) => [i.name, i.price])).toContainEqual(['Masala Chai', 15]);
    expect(call('GET', '/api/admin/menu/categories').body.map((c) => c.name)).toEqual(['Tea', 'Coffee', 'Snacks']);
    expect(call('POST', '/api/phone/setup', SHOP).status).toBe(409);
  });

  it('starts empty when the owner wants that, and never adds items to a menu that is there', () => {
    call('POST', '/api/phone/setup', { ...SHOP, sample: false });
    expect(call('GET', '/api/menuitems').body).toEqual([]);
  });

  it.each([[{ name: ' ' }, 'Enter the name of your business.'], [{ name: 'x'.repeat(101) }, 'Enter the name of your business.'], [{ type: 'pharmacy' }, 'Choose what kind of business it is.'], [{ type: 'toString' }, 'Choose what kind of business it is.'],
    [{ mobile: '12345' }, 'Enter a 10-digit mobile number.'], [{ mobile: '5825012345' }, 'Enter a 10-digit mobile number.'], [{ salt: 'x' }, 'Choose a PIN of 4 to 6 digits.'], [{ proof: '1234' }, 'Choose a PIN of 4 to 6 digits.']])('refuses %j and saves nothing', (more, message) => {
    expect(call('POST', '/api/phone/setup', { ...SHOP, ...more })).toEqual({ status: 400, body: { message } });
    expect(call('GET', '/api/phone').body).toMatchObject({ setUp: false, shop: 'My shop' });
  });

  it('has a starter menu with a price for every kind of shop', () => {
    Object.entries(STARTER_MENUS).forEach(([type, items]) => {
      expect(items.length, type).toBeGreaterThan(4);
      items.forEach(([category, name, price]) => expect(category && name && price > 0, `${type} ${name}`).toBe(true));
    });
  });
});

describe('the PIN', () => {
  beforeEach(() => { call('POST', '/api/phone/setup', SHOP); openApp(); });

  it('keeps everything closed until it is right', () => {
    ['/api/bills', '/api/orders', '/api/menuitems', '/api/admin/store', '/api/auth/me'].forEach((url) => expect(call('GET', url), url).toEqual({ status: 401, body: null }));
    expect(call('POST', '/api/orders', { items: [] }).status).toBe(401);
    expect(call('GET', '/api/phone').body).toMatchObject({ setUp: true, locked: true, salt: SALT, shop: 'Asha Tea' });
    expect(unlock(WRONG)).toEqual({ status: 403, body: { code: 'wrong-pin', waitSeconds: 0 } });
    expect(unlock(RIGHT).status).toBe(200);
    expect(call('GET', '/api/orders').status).toBe(200);
    call('POST', '/api/auth/logout');
    expect(call('GET', '/api/orders').status).toBe(401);
  });

  it('makes a guesser wait longer and longer, also when the app is closed in between', () => {
    [0, 0, 0, 0, 60].forEach((waitSeconds) => expect(unlock(WRONG).body.waitSeconds).toBe(waitSeconds));
    openApp();
    expect(unlock(RIGHT)).toEqual({ status: 429, body: { code: 'wait', waitSeconds: 60 } });
    expect(call('GET', '/api/phone').body.waitSeconds).toBe(60);
    clock.now = new Date(clock.now.getTime() + 60000);
    expect(unlock(WRONG).body.waitSeconds).toBe(120);
    clock.now = new Date(clock.now.getTime() + 120000);
    expect(unlock(RIGHT).status).toBe(200);
    openApp();
    expect(unlock(WRONG).body.waitSeconds).toBe(0);
  });

  it('is changed only from inside the app, or once after Android asked for the lock of the phone', () => {
    const next = { salt: 'cd'.repeat(16), proof: WRONG };
    expect(call('PUT', '/api/phone/pin', next).status).toBe(403);
    session.confirmed = true;
    expect(call('PUT', '/api/phone/pin', { salt: '', proof: '' }).status).toBe(400);
    expect(call('PUT', '/api/phone/pin', next).status).toBe(200);
    expect(session.confirmed).toBe(false);
    openApp();
    expect(unlock(RIGHT).status).toBe(403);
    expect(unlock(WRONG).status).toBe(200);
    expect(call('PUT', '/api/phone/pin', { salt: SALT, proof: RIGHT }).status).toBe(200);
  });

  it('opens with a finger only when Android said so, once, and not when the owner switched it off', () => {
    const finger = () => call('POST', '/api/phone/finger').status;
    const now = () => call('GET', '/api/phone').body;
    openApp();
    expect(finger()).toBe(403);
    expect(call('PUT', '/api/phone/finger', { on: false }).status).toBe(403);
    for (let i = 0; i < 5; i += 1) unlock(WRONG);
    session.finger = true;
    expect(finger()).toBe(200);
    expect(now()).toMatchObject({ locked: false, waitSeconds: 0 });
    openApp();
    expect(finger()).toBe(403);
    unlock(RIGHT);
    call('PUT', '/api/phone/finger', { on: false });
    openApp();
    session.finger = true;
    expect([now().finger, finger(), now().locked]).toEqual([false, 403, true]);
  });

  it('goes with the shop to the new phone', async () => {
    db = await carryOver(db, 'move');
    openApp();
    expect(call('GET', '/api/phone').body).toMatchObject({ setUp: true, locked: true, moved: false });
    expect(unlock(RIGHT).status).toBe(200);
  });

  it('is needed to stop the shop on this phone or to see how many bills there are', () => {
    expect([call('GET', '/api/phone/backup').status, call('POST', '/api/phone/moved').status, call('DELETE', '/api/phone/moved').status]).toEqual([401, 401, 401]);
  });

  it('is worked out the same each time, and differently for another PIN or another phone', async () => {
    const proof = await proofOf('2468', SALT);
    expect(proof).toMatch(/^[0-9a-f]{64}$/);
    expect(await proofOf('2468', SALT)).toBe(proof);
    expect(await proofOf('2469', SALT)).not.toBe(proof);
    expect(await proofOf('2468', newSalt())).not.toBe(proof);
    expect(['1234', '123456'].every(isPin) && !['123', '1234567', '12a4', ''].some(isPin)).toBe(true);
  });
});

group('the texts of the offline app', () => {
  it('are there in all three languages, with the same places to fill', () => {
    Object.entries(ALL_WORDS).forEach(([key, texts]) => {
      expect(texts.filter(Boolean), key).toHaveLength(3);
      expect(new Set(texts.map((x) => (x.match(/\{\w+\}/g) ?? []).join())).size, key).toBe(1);
    });
    expect(phoneWord('gu', 'wait', { seconds: 5 })).toContain('5');
    expect(phoneWord('xx', 'open')).toBe('Open');
    expect(phoneWord('en', 'nothing')).toBe('nothing');
  });
});
