import { describe, expect, it } from 'vitest';
import { counterKey, moveLine } from './retailKeys';

const BILL = { hasLines: true, hasDiscounts: true, hasReceipt: true, inScan: true, scanEmpty: true };
const box = (tagName) => ({ tagName });

describe('counter keys', () => {
  it('maps the function keys, Delete, the arrows and Esc', () => {
    const map = { F2: 'pay', F3: 'quantity', F4: 'hold', F7: 'discount', F8: 'held', F9: 'reprint', F10: 'clear', Delete: 'remove', ArrowUp: 'up', ArrowDown: 'down', Escape: 'scan' };
    for (const [key, action] of Object.entries(map)) expect(counterKey({ key }, BILL)).toBe(action);
  });

  it('does nothing in a window, while busy, with Ctrl or Alt, for a held key or another key (negative)', () => {
    expect(counterKey({ key: 'F2' }, { ...BILL, windowOpen: true })).toBeNull();
    expect(counterKey({ key: 'F4' }, { ...BILL, busy: true })).toBeNull();
    expect(counterKey({ key: 'F2', ctrlKey: true }, BILL)).toBeNull();
    expect(counterKey({ key: 'F4', altKey: true }, BILL)).toBeNull();
    expect(counterKey({ key: 'F2', repeat: true }, BILL)).toBeNull();
    expect(counterKey({ key: 'ArrowDown', repeat: true }, BILL)).toBe('down');
    for (const key of ['F1', 'F5', 'F6', 'F11', 'F12', 'Enter', 'a']) expect(counterKey({ key }, BILL)).toBeNull();
    expect(counterKey(null, BILL)).toBeNull();
  });

  it('needs items, discounts or a last bill for the keys that use them (negative)', () => {
    for (const key of ['F2', 'F3', 'F4', 'F10', 'Delete', 'ArrowUp']) expect(counterKey({ key }, { ...BILL, hasLines: false })).toBeNull();
    expect(counterKey({ key: 'F8' }, {})).toBe('held');
    expect(counterKey({ key: 'F7' }, { ...BILL, hasDiscounts: false })).toBeNull();
    expect(counterKey({ key: 'F9' }, { ...BILL, hasReceipt: false })).toBeNull();
  });

  it('leaves Delete and the arrows to a box that is being typed in (negative)', () => {
    const typing = { ...BILL, inScan: false };
    for (const key of ['Delete', 'ArrowUp', 'ArrowDown']) {
      expect(counterKey({ key, target: box('INPUT') }, typing)).toBeNull();
      expect(counterKey({ key, target: box('SELECT') }, typing)).toBeNull();
      expect(counterKey({ key, target: box('BODY') }, typing)).not.toBeNull();
    }
    expect(counterKey({ key: 'Delete', target: box('INPUT') }, { ...BILL, scanEmpty: false })).toBeNull();
    expect(counterKey({ key: 'F2', target: box('INPUT') }, typing)).toBe('pay');
  });

  it('moves one row and stops at the ends', () => {
    const lines = [{ productId: 7 }, { productId: 5 }, { productId: 9 }];
    expect(moveLine(lines, 7, 1)).toBe(5);
    expect(moveLine(lines, 9, 1)).toBe(9);
    expect(moveLine(lines, 7, -1)).toBe(7);
    expect(moveLine(lines, null, 1)).toBe(5);
    expect(moveLine([], 7, 1)).toBeNull();
  });
});
