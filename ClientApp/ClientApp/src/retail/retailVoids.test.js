import { describe, it, expect } from 'vitest';
import { pinOf, lineVoid, billVoid, voidWhat, rangeQuery } from './retailVoids';

// P6-02b (Mahesh, 15 Dec 2026): what the counter sends when something is taken off a bill.
describe('retailVoids', () => {
  it('accepts a 4 to 6 digit PIN and nothing else', () => {
    expect(pinOf(' 1234 ')).toBe('1234');
    expect(pinOf('123456')).toBe('123456');
    // Negative: too short, too long, letters, empty.
    expect(pinOf('123')).toBeNull();
    expect(pinOf('1234567')).toBeNull();
    expect(pinOf('12a4')).toBeNull();
    expect(pinOf('')).toBeNull();
    expect(pinOf(undefined)).toBeNull();
  });

  it('describes one item taken off with its amount and reason', () => {
    const line = { productId: 4, name: 'Butter', quantity: 2, price: 56, gstRate: 12 };
    const sent = lineVoid(line, '1234', '  wrong item ');
    expect(sent).toMatchObject({ kind: 'line', productId: 4, quantity: 2, pin: '1234', reason: 'wrong item' });
    expect(sent.amount).toBeGreaterThan(0);
    // No PIN or reason when the manager takes it off.
    expect(lineVoid(line)).toMatchObject({ pin: null, reason: null });
    expect(lineVoid(line, null, '   ').reason).toBeNull();
  });

  it('describes a cleared bill by its item count and total', () => {
    expect(billVoid([{}, {}, {}], 190.456, '1234', '')).toEqual({ kind: 'bill', lines: 3, amount: 190.46, pin: '1234', reason: null });
  });

  it('names each kind of removal for the owner list', () => {
    expect(voidWhat({ kind: 'line', name: 'Salt', quantity: '1.500' })).toEqual(['retail.voids.whatLine', { name: 'Salt', quantity: 1.5 }]);
    expect(voidWhat({ kind: 'held', name: 'Table aunty', lines: 4 })).toEqual(['retail.voids.whatHeld', { name: 'Table aunty', count: 4 }]);
    expect(voidWhat({ kind: 'bill', lines: 2 })).toEqual(['retail.voids.whatBill', { count: 2 }]);
  });

  it('builds the date query and leaves it empty for today', () => {
    expect(rangeQuery('2026-12-01', '2026-12-15')).toBe('?from=2026-12-01&to=2026-12-15');
    expect(rangeQuery('2026-12-01', '')).toBe('?from=2026-12-01');
    expect(rangeQuery(null, undefined)).toBe('');
  });
});
