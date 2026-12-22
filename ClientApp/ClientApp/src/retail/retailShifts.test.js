import { describe, it, expect } from 'vitest';
import { differenceKey, differenceOf, openingOf, readCounts } from './retailShifts';

// P6-01b (Mahesh, 15 Dec 2026): reading the opening cash and the drawer count.
describe('shift helpers', () => {
  it('reads the opening cash and refuses empty, words, 3 decimals and above ₹1,00,000 (negative)', () => {
    expect(openingOf('0')).toEqual({ value: 0 });
    expect(openingOf(' 1500.50 ')).toEqual({ value: 1500.5 });
    expect(openingOf('100000')).toEqual({ value: 100000 });
    expect(openingOf('')).toEqual({ error: 'retail.shifts.openingNeeded' });
    expect(openingOf('five')).toEqual({ error: 'retail.shifts.amountNumbers' });
    expect(openingOf('-5')).toEqual({ error: 'retail.shifts.amountNumbers' });
    expect(openingOf('1.555')).toEqual({ error: 'retail.shifts.amountDecimals' });
    expect(openingOf('100000.01')).toEqual({ error: 'retail.shifts.openingRange' });
  });

  it('adds up the count, skipping empty boxes and zeros', () => {
    expect(readCounts({ 500: '2', 100: ' 3 ', 20: '', 1: '9', 10: '0' })).toEqual({ counts: { 500: 2, 100: 3, 1: 9 }, total: 1309 });
    expect(readCounts({})).toEqual({ counts: {}, total: 0 });
  });

  it('refuses part pieces, words and more than 10000 pieces (negative)', () => {
    expect(readCounts({ 50: '1.5' })).toEqual({ error: 'retail.shifts.piecesWhole', value: 50 });
    expect(readCounts({ 10: 'ten' })).toEqual({ error: 'retail.shifts.piecesWhole', value: 10 });
    expect(readCounts({ 1: '10001' })).toEqual({ error: 'retail.shifts.piecesWhole', value: 1 });
  });

  it('says whether the drawer is short, extra or matches', () => {
    expect(differenceOf(1379, 1389)).toBe(-10);
    expect(differenceOf(0.3, 0.1)).toBe(0.2);
    expect(differenceKey(-10)).toBe('retail.shifts.short');
    expect(differenceKey(5)).toBe('retail.shifts.over');
    expect(differenceKey(0)).toBe('retail.shifts.even');
    expect(differenceKey(null)).toBeNull();
  });
});
