// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import PhoneKitchenPage, { wifiText } from './PhoneKitchenPage.jsx';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';

const PAGE = fs.readFileSync(path.resolve(process.cwd(), '../../mobile/android/app/src/offline/assets/kitchen/index.html'), 'utf8');

describe('OFFA12 page Kitchen screen on the shop phone', () => {
  let state;
  beforeEach(() => {
    state = { on: false, phones: [], nets: [] };
    window.AioKitchen = { state: () => JSON.stringify(state), turn: vi.fn(), remove: vi.fn(), openHotspot: vi.fn() };
    window.fetch = vi.fn(async () => new Response('{}', { status: 200 }));
  });
  afterEach(() => { cleanup(); delete window.AioKitchen; vi.restoreAllMocks(); });
  const show = (again = vi.fn()) => { render(<I18nProvider><PhoneKitchenPage again={again} /></I18nProvider>); return again; };

  it('turns the screen on in the shop and in the app', async () => {
    const again = show();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on the kitchen screen' }));
    await waitFor(() => expect(again).toHaveBeenCalled());
    expect(window.AioKitchen.turn).toHaveBeenCalledWith(true);
    expect(JSON.parse(window.fetch.mock.calls[0][1].body)).toEqual({ on: true });
  });

  it('nothing is turned on when the shop says no (negative)', async () => {
    window.fetch = vi.fn(async () => new Response('{}', { status: 401 }));
    const again = show();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Turn on the kitchen screen' })); });
    expect(window.AioKitchen.turn).not.toHaveBeenCalled();
    expect(again).not.toHaveBeenCalled();
  });

  it('asks for the hotspot first and shows the code when it is on', () => {
    state = { on: true, port: 47820, nets: [], code: '123456', phones: [] };
    show();
    expect(screen.getByRole('status')).toHaveTextContent('The hotspot is off');
    expect(screen.queryByTestId('kitchen-code')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the hotspot settings' }));
    expect(window.AioKitchen.openHotspot).toHaveBeenCalled();
    state = { ...state, nets: [{ address: '192.168.43.1', hotspot: true }] };
    act(() => { window.dispatchEvent(new Event('phone-kitchen-phones')); });
    expect(screen.getByTestId('kitchen-code')).toHaveTextContent('123456');
    expect(screen.getByAltText('http://192.168.43.1:47820')).toBeInTheDocument();
    expect(screen.getByText(/open 192\.168\.43\.1:47820 in its browser/)).toBeInTheDocument();
  });

  it('KITCHEN2: says whether the kitchen phone came through, and from which network', () => {
    state = { on: true, port: 47820, nets: [{ address: '10.102.221.170', hotspot: true }], code: '123456', phones: [], knock: null };
    show();
    const look = (knock) => { state = { ...state, knock }; act(() => { window.dispatchEvent(new Event('phone-kitchen-phones')); }); return screen.getByRole('status').textContent; };
    expect(look(null)).toMatch(/has not reached this phone yet.*another Wi-Fi/);
    expect(look({ at: 1766990000000, near: false })).toMatch(/from another network at/);
    expect(look({ at: 1766990000000, near: true })).toMatch(/reached this phone at/);
  });

  it('KITCHEN2: with a hotspot and a Wi-Fi the owner says where the kitchen phone is', () => {
    state = { on: true, port: 47820, nets: [{ address: '10.102.221.170', hotspot: true }, { address: '192.168.1.7', hotspot: false }], code: '123456', phones: [] };
    show();
    expect(screen.getByAltText('http://10.102.221.170:47820')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('the same Wi-Fi'));
    expect(screen.getByAltText('http://192.168.1.7:47820')).toBeInTheDocument();
    state = { ...state, nets: [state.nets[0]] };
    act(() => { window.dispatchEvent(new Event('phone-kitchen-phones')); });
    expect(screen.getByAltText('http://10.102.221.170:47820')).toBeInTheDocument();
  });

  it('KITCHEN2: makes a code that connects the kitchen phone to the hotspot, and keeps the name', () => {
    localStorage.removeItem('kitchen-wifi');
    state = { on: true, port: 47820, nets: [], code: '123456', phones: [] };
    show();
    expect(screen.queryByText(/Scan this first/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Name of the hotspot'), { target: { value: 'Shop phone' } });
    fireEvent.change(screen.getByLabelText('Password of the hotspot'), { target: { value: 'chai;1234' } });
    expect(screen.getByAltText('Shop phone')).toBeInTheDocument();
    cleanup();
    show();
    expect(screen.getByLabelText('Name of the hotspot')).toHaveValue('Shop phone');
    expect(wifiText({ name: 'A;B', password: 'x:"y\\' })).toBe('WIFI:T:WPA;S:A\\;B;P:x\\:\\"y\\\\;;');
    expect(wifiText({ name: 'Open', password: '' })).toBe('WIFI:T:nopass;S:Open;;');
    localStorage.setItem('kitchen-wifi', 'damaged');
    cleanup();
    show();
    expect(screen.getByLabelText('Name of the hotspot')).toHaveValue('');
  });

  it('shows the connected phones and takes one away', () => {
    state = { on: true, port: 47820, nets: [{ address: '192.168.43.1', hotspot: true }], code: '123456', phones: [{ id: 'ab12', name: 'Redmi 9', at: 1766990000000 }] };
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Redmi 9' }));
    expect(window.AioKitchen.remove).toHaveBeenCalledWith('ab12');
  });

  it('asks before it turns off, and says when the start failed', async () => {
    state = { on: true, port: 47820, nets: [], code: '123456', phones: [] };
    const again = show();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off the kitchen screen' }));
    expect(window.AioKitchen.turn).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Turn off the kitchen screen' }).at(-1));
    await waitFor(() => expect(again).toHaveBeenCalled());
    expect(window.AioKitchen.turn).toHaveBeenCalledWith(false);
    state = { ...state, failed: true };
    act(() => { window.dispatchEvent(new Event('phone-kitchen-phones')); });
    expect(screen.getByRole('alert')).toHaveTextContent('could not start');
  });
});

// The page of the kitchen phone with the real engine behind it; join and keys as in KitchenServer.kt.
describe.skipIf(!hasSqlite)('OFFA12 page on the kitchen phone', () => {
  const KEY = 'a'.repeat(64);
  let shop; let net; let phones;
  const answerOf = (method, url, headers, body) => {
    if (net.down) return null;
    if (url === '/join') return body.code === '123456' ? [200, { key: KEY }] : [net.wait ? 429 : 403, {}];
    if (net.keys && headers['X-Kitchen'] !== KEY) return [401, {}];
    if (net.locked) return [503, {}];
    const a = method === 'GET' ? shop.call('GET', '/api/phone/kitchen') : shop.call('PUT', `/api/phone/kitchen/${url.split('/')[2]}`, body);
    return [a.status, a.body];
  };
  function openPhone({ hash = '#123456', lang = 'en', store = {} } = {}) {
    const dom = new JSDOM(PAGE, {
      url: `http://192.168.43.1:47820/${hash}`, runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(w) {
        Object.entries(store).forEach(([k, v]) => w.localStorage.setItem(k, v));
        Object.defineProperty(w.navigator, 'language', { value: lang });
        w.rings = 0;
        w.AudioContext = class { currentTime = 0; resume() {} createOscillator() { w.rings += 1; return { frequency: {}, connect() {}, start() {}, stop() {} }; } createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; } };
        w.HTMLCanvasElement.prototype.getContext = () => null;
        w.setInterval = (work, every) => { if (every === 2000) w.tick = work; return 1; };
        w.XMLHttpRequest = class {
          headers = {};
          open(m, u) { this.m = m; this.u = u; }
          setRequestHeader(k, v) { this.headers[k] = v; }
          send(body) { const a = answerOf(this.m, this.u, this.headers, body ? JSON.parse(body) : null); if (!a) this.onerror(); else { [this.status] = a; this.responseText = JSON.stringify(a[1]); this.onload(); } }
        };
      },
    });
    phones.push(dom);
    const { window: w } = dom;
    const $ = (id) => w.document.getElementById(id);
    return {
      w, $, look: () => w.tick(), open: () => $('enter').click(), tokens: () => [...w.document.querySelectorAll('.card')].map((c) => Number(c.dataset.token)),
      press: (words) => [...w.document.querySelectorAll('.card button')].find((b) => b.textContent === words).click(), text: () => $('list').textContent,
    };
  }
  beforeEach(async () => { net = { keys: true }; phones = []; shop = await openShop(); shop.good('PUT', '/api/phone/kitchen', { on: true }); });
  afterEach(() => { phones.forEach((d) => d.window.close()); vi.restoreAllMocks(); });

  it('one tap after the scan opens it, a new order rings, and it goes from start to given', () => {
    const p = openPhone();
    expect(p.$('code').hidden).toBe(true);
    p.open();
    expect(p.w.location.hash).toBe('');
    expect(p.w.localStorage.getItem('kitchen-key')).toBe(KEY);
    expect([p.$('none').hidden, p.$('shop').textContent]).toEqual([false, 'Phone Chai · Kitchen']);
    const bill = shop.bill();
    p.look();
    expect(p.tokens()).toHaveLength(1);
    expect(p.w.rings).toBe(3);
    const button = p.w.document.querySelector('.card button');
    p.look();
    expect(p.w.rings).toBe(3);
    expect(p.w.document.querySelector('.card button')).toBe(button); // a finger on it does not miss it
    p.press('Start');
    p.press('Ready');
    expect(p.text()).toContain('Not paid yet');
    p.press('Not ready');
    shop.payAll(bill);
    p.look();
    p.press('Ready');
    p.press('Given');
    expect(p.tokens()).toEqual([]);
    expect(shop.good('GET', `/api/orders/${bill.orderId}`).status).toBe('Completed');
  });

  it('two kitchen phones show the same, and the second cannot do an old step again (negative)', () => {
    const a = openPhone(); const b = openPhone();
    a.open(); b.open();
    shop.order();
    a.look(); b.look();
    a.press('Ready');
    b.press('Ready');
    expect(b.text()).toContain('Not ready');
    expect(b.$('say').hidden).toBe(true);
  });

  it('a wrong code and too many of them are said, and typing the right one works (negative)', () => {
    const p = openPhone({ hash: '' });
    p.$('code').value = '000000';
    p.open();
    expect(p.$('doorBad').textContent).toMatch(/not right or is too old/);
    net.wait = true;
    p.open();
    expect(p.$('doorBad').textContent).toMatch(/Wait one minute/);
    p.$('code').value = '123456';
    p.open();
    expect(p.$('door').hidden).toBe(true);
  });

  it('out of reach: it says so, keeps the orders, blocks the buttons and comes back by itself (negative)', () => {
    const p = openPhone();
    p.open();
    shop.order();
    p.look();
    net.down = true;
    const now = p.w.Date.now();
    p.w.Date.now = () => now + 5000;
    p.look();
    expect(p.$('say').hidden).toBe(true);
    p.w.Date.now = () => now + 7000;
    p.look();
    expect(p.$('say').textContent).toMatch(/No connection to the shop phone/);
    expect(p.tokens()).toHaveLength(1);
    expect(p.w.document.querySelector('.card button').disabled).toBe(true);
    net.down = false;
    p.look();
    expect([p.$('say').hidden, p.$('net').textContent]).toEqual([true, 'Connected']);
  });

  it('a locked shop phone and a removed kitchen phone are told apart (negative)', () => {
    const p = openPhone({ hash: '', store: { 'kitchen-key': KEY } });
    p.open();
    net.locked = true;
    p.look();
    expect(p.$('say').textContent).toMatch(/enter the PIN there/);
    net.locked = false;
    p.look();
    expect(p.$('say').hidden).toBe(true);
    const gone = openPhone({ hash: '', store: { 'kitchen-key': 'b'.repeat(64) } });
    gone.open();
    expect([gone.$('door').hidden, gone.$('code').hidden, gone.w.localStorage.getItem('kitchen-key')]).toEqual([false, false, null]);
  });

  it('a cancelled order rings and says not to cook it; more dishes are marked as new', () => {
    const p = openPhone();
    p.open();
    const { orderId } = shop.order();
    p.look();
    const token = p.tokens()[0];
    shop.good('POST', `/api/orders/${orderId}/add-items`, { version: shop.good('GET', `/api/orders/${orderId}`).version, items: [{ menuItemId: shop.chai.id, quantity: 3 }] });
    p.look();
    expect(p.w.rings).toBe(6);
    expect(p.text()).toContain('3 × Masala ChaiNEW');
    shop.db.run("UPDATE orders SET status = 'Cancelled' WHERE id = ?", [orderId]);
    p.look();
    expect(p.$('say').textContent).toContain(`Token ${token}: do not cook it any more`);
    expect(p.w.rings).toBe(9);
  });

  it('a dish name or note is only text, never part of the page (negative)', () => {
    const p = openPhone();
    p.open();
    const odd = shop.dish('<img src=x onerror=alert(1)>', 10);
    const { addOns } = shop.good('PUT', `/api/admin/menu/items/${odd.id}/options`, { variants: [], addOns: [{ id: null, name: '<i>Extra</i>', price: 5 }] });
    shop.order([{ menuItemId: odd.id, quantity: 1, note: '<b>hot</b>', addOnIds: [addOns[0].id] }]);
    p.look();
    expect(p.w.document.querySelector('.card img, .card b, .card i')).toBeNull();
    expect(p.text()).toContain('<img src=x onerror=alert(1)><i>Extra</i> (+5.00)<b>hot</b>');
  });

  it('late orders get their colour, and the page speaks Gujarati and Hindi', () => {
    const p = openPhone({ lang: 'gu-IN' });
    p.open();
    shop.order();
    p.look();
    const later = (minutes) => { shop.clock.now = new Date(shop.clock.now.getTime() + minutes * 60000); p.look(); return p.w.document.querySelector('.card').className; };
    expect([later(14), later(1), later(15)]).toEqual(['card', 'card late', 'card very']);
    expect(p.text()).toContain('તૈયાર');
    p.$('lang').value = 'hi';
    p.$('lang').onchange();
    expect(p.text()).toContain('तैयार');
    expect(p.w.localStorage.getItem('kitchen-lang')).toBe('hi');
  });

  const show = (p, view) => { p.$('view').value = view; p.$('view').onchange(); };
  const views = (p) => [...p.$('view').options].map((o) => o.textContent);

  it('OFFA16c: a screen for one station shows only its dishes and rings only for them', () => {
    const station = shop.good('POST', '/api/admin/menu/stations', { name: 'Tandoor', sortOrder: 1 });
    const naan = shop.good('POST', '/api/admin/menu/items', { ...shop.good('GET', '/api/admin/menu/items')[0], name: 'Naan', shortCode: null, stationId: station.id });
    const p = openPhone();
    p.open();
    expect(views(p)).toEqual(['All dishes', 'Main kitchen', 'Tandoor', 'Tokens for guests']);
    show(p, String(station.id));
    shop.order();
    p.look();
    expect([p.tokens(), p.w.rings]).toEqual([[], 0]);
    shop.order([{ menuItemId: naan.id, quantity: 2 }, { menuItemId: shop.chai.id, quantity: 1 }]);
    p.look();
    expect([p.tokens().length, p.w.rings]).toEqual([1, 3]);
    expect(p.text()).toContain('2 × Naan');
    expect(p.text()).not.toContain('Masala Chai');
    show(p, 'main');
    expect(p.tokens()).toHaveLength(2);
    expect(p.text()).not.toContain('Naan');
    // The station is switched off: this screen shows everything again, and nothing is lost.
    show(p, String(station.id));
    shop.good('PUT', `/api/admin/menu/stations/${station.id}`, { name: 'Tandoor', sortOrder: 1, isActive: false });
    p.look();
    expect([views(p), p.tokens().length]).toEqual([['All dishes', 'Tokens for guests'], 2]);
  });

  it('OFFA16c: the screen for guests shows the tokens, calls a ready one by voice and has no buttons', async () => {
    vi.useFakeTimers();
    const said = [];
    const p = openPhone({ store: { 'kitchen-view': 'tokens' } });
    Object.assign(p.w, { setTimeout: globalThis.setTimeout, SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } }, speechSynthesis: { getVoices: () => [{ lang: 'en-IN' }], speak: (u) => { said.push(u.text); u.onend(); } } });
    p.open();
    expect(p.$('shop').textContent).toBe('Phone Chai · Tokens for guests');
    const { orderId } = shop.order([{ menuItemId: shop.chai.id, quantity: 1, note: 'for table of Meena' }]);
    p.look();
    const [cooking, ready] = p.w.document.querySelectorAll('#board section');
    expect([cooking.querySelector('b').textContent, ready.querySelector('b'), p.w.rings]).toEqual(['1', null, 0]);
    const step = (status) => { const o = shop.good('GET', '/api/phone/kitchen').orders[0]; shop.good('PUT', `/api/phone/kitchen/${orderId}`, { status, version: o.version }); p.look(); };
    step('Ready');
    await vi.advanceTimersByTimeAsync(3000);
    expect(p.w.document.querySelector('#board .done b').textContent).toBe('1');
    expect(p.$('board').textContent).not.toContain('Meena');
    expect([said, p.w.rings]).toEqual([['Token 1 ready', 'Token 1 ready'], 3]);
    p.look();
    step('Call');
    await vi.advanceTimersByTimeAsync(3000);
    expect(said).toHaveLength(4);
    expect(p.w.document.querySelectorAll('.card, #board button')).toHaveLength(0);
    vi.useRealTimers();
  });

  it('OFFA16c: the cook calls a ready token again; too soon is said (negative)', () => {
    const p = openPhone();
    p.open();
    shop.order();
    p.look();
    p.press('Ready');
    p.press('Call');
    expect(p.$('say').hidden).toBe(true);
    p.press('Call');
    expect(p.$('say').textContent).toMatch(/wait a few seconds/);
  });
});
