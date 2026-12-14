// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { MAX_HELD, heldKey, readHeld, holdOrder, removeHeld, resumeLines, heldAmount, heldItemCount } from './heldOrders';
import { posKeyAction, posShortcutList } from './posKeys';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

// HOLD1 (Mahesh, 13 Dec 2026): hold an order on this till and take it back later.
const MENU = [
  { id: 1, name: 'Thali', price: 150, isAvailable: true },
  { id: 2, name: 'Lassi', price: 40, isAvailable: true },
  { id: 3, name: 'Paneer', price: 500, isAvailable: true },
];
const ORDER = {
  cart: [
    { key: '1|||', id: 1, name: 'Thali', price: 150, quantity: 2, note: 'less spicy', variantId: null, addOnIds: [], choiceIds: [], options: null },
    { key: '2|||', id: 2, name: 'Lassi (large)', price: 60, quantity: 1, note: '', variantId: 9, addOnIds: [], choiceIds: [], options: 'large' },
    { key: '3-w', id: 3, name: 'Paneer (0.5 kg)', price: 250, measure: 0.5, quantity: 1, note: '' },
  ],
  orderType: 'Delivery',
  table: '',
  customerName: 'Asha Patel',
  customerPhone: '9825012345',
  deliveryAddress: '12 Station Road, Anand',
};
const KEY = heldKey({ tenantId: '1', outletId: '1' });

beforeEach(() => window.localStorage.clear());

describe('HOLD1 held orders', () => {
  it('hold and resume keep every field, line and note', () => {
    const result = holdOrder(KEY, ORDER, MENU, new Date('2026-12-13T10:00:00Z'));
    expect(result.ok).toBe(true);
    const held = readHeld(KEY)[0];
    expect(held).toMatchObject({ orderType: 'Delivery', customerName: 'Asha Patel', customerPhone: '9825012345', deliveryAddress: '12 Station Road, Anand' });
    expect(heldItemCount(held)).toBe(4);
    expect(heldAmount(held)).toBe(610);
    const { lines, dropped } = resumeLines(held, MENU);
    expect(dropped).toEqual([]);
    expect(lines).toEqual(ORDER.cart);
  });

  it('refuses the 21st held order and an empty order', () => {
    for (let n = 0; n < MAX_HELD; n++) expect(holdOrder(KEY, ORDER, MENU).ok).toBe(true);
    const full = holdOrder(KEY, ORDER, MENU);
    expect(full).toMatchObject({ ok: false, error: 'full' });
    expect(readHeld(KEY)).toHaveLength(MAX_HELD);
    expect(holdOrder(heldKey({ tenantId: '1', outletId: '2' }), { ...ORDER, cart: [] }, MENU)).toMatchObject({ ok: false, error: 'empty' });
  });

  it('keeps each business and outlet apart', () => {
    holdOrder(KEY, ORDER, MENU);
    expect(readHeld(heldKey({ tenantId: '2', outletId: '1' }))).toEqual([]);
    expect(readHeld(heldKey({ tenantId: '1', outletId: '2' }))).toEqual([]);
    expect(heldKey({ tenantId: '1', outletId: '1' })).not.toBe(heldKey({ tenantId: '2', outletId: '1' }));
  });

  it('uses the new menu price on resume, for plain, sized and weighed lines', () => {
    holdOrder(KEY, ORDER, MENU);
    const newMenu = MENU.map((i) => ({ ...i, price: i.price + 10 }));
    const { lines } = resumeLines(readHeld(KEY)[0], newMenu);
    expect(lines.map((l) => l.price)).toEqual([160, 70, 255]);
  });

  it('leaves out a dish that is gone or not available and names it', () => {
    holdOrder(KEY, ORDER, MENU);
    const menu = [{ ...MENU[0], isAvailable: false }, MENU[2]];
    const { lines, dropped } = resumeLines(readHeld(KEY)[0], menu);
    expect(dropped).toEqual(['Thali', 'Lassi (large)']);
    expect(lines.map((l) => l.id)).toEqual([3]);
  });

  it('removes one held order and survives broken storage', () => {
    const first = holdOrder(KEY, ORDER, MENU).entry;
    holdOrder(KEY, ORDER, MENU);
    expect(removeHeld(KEY, first.id)).toHaveLength(1);
    window.localStorage.setItem(KEY, '{not json');
    expect(readHeld(KEY)).toEqual([]);
  });

  it('F7 holds the order and is in the keys list, with texts in three languages', () => {
    expect(posKeyAction({ key: 'F7', target: document.body })).toBe('hold');
    expect(posKeyAction({ key: 'F7', shiftKey: true, target: document.body })).toBe(null);
    expect(posShortcutList({ hasCodes: false, canTable: true, canType: true, canBill: true }).some(([key]) => key === 'F7')).toBe(true);
    for (const key of ['hold.button', 'hold.list', 'hold.title', 'hold.done', 'hold.full', 'hold.failed', 'hold.resume', 'hold.remove',
      'hold.empty', 'hold.resumed', 'hold.dropped', 'hold.items', 'keys.hold']) {
      for (const dict of [en, hi, gu]) expect(dict[key], key).toBeTruthy();
    }
  });
});
