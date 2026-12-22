import { describe, it, expect } from 'vitest';
import { scanReader } from './retailScanner';
import { cashNotes } from './retailCash';

const BOX = { value: '1' };
// Sends the text with the same pause before every key, then Enter; gives what the Enter gave.
function type(text, gap, { target = BOX, reader = scanReader(), enterGap = gap } = {}) {
  let time = 1000;
  for (const key of text) {
    expect(reader.press(key, time, target)).toBeNull();
    time += gap;
  }
  return reader.press('Enter', time - gap + enterGap, target);
}

describe('GROCUI3 scan reader', () => {
  it('reads a fast code that ends with Enter, with what the box held before', () => {
    expect(type('8901000000019', 5)).toEqual({ code: '8901000000019', target: BOX, value: '1' });
    expect(type('96385074', 40)?.code).toBe('96385074');
    expect(type('AB-1234567', 10)?.code).toBe('AB-1234567');
  });

  it('leaves typing alone (neg): slow keys, short numbers, amounts, words, a late Enter', () => {
    expect(type('8901000000019', 41)).toBeNull();
    expect(type('8901000000019', 120)).toBeNull();
    expect(type('1234567', 5)).toBeNull();
    expect(type('100000.50', 5)).toBeNull();
    expect(type('basmatirice', 5)).toBeNull();
    expect(type('8901000000019', 5, { enterGap: 300 })).toBeNull();
    expect(scanReader().press('Enter', 5, BOX)).toBeNull();
  });

  it('starts again after a pause, another key or another box', () => {
    const reader = scanReader();
    reader.press('7', 0, BOX);
    expect(type('8901000000019', 5, { reader })?.code).toBe('8901000000019');
    const other = scanReader();
    for (let i = 0; i < 9; i += 1) other.press('1', i, BOX);
    other.press('Backspace', 10, BOX);
    expect(other.press('Enter', 11, BOX)).toBeNull();
    const moved = scanReader();
    for (let i = 0; i < 9; i += 1) moved.press('1', i, BOX);
    expect(moved.press('Enter', 10, { value: '' })).toBeNull();
  });

  it('a Shift from the scanner does not break the code', () => {
    const reader = scanReader();
    '12345678'.split('').forEach((key, i) => { reader.press('Shift', i * 4, BOX); reader.press(key, i * 4 + 2, BOX); });
    expect(reader.press('Enter', 34, BOX)?.code).toBe('12345678');
  });
});

describe('GROCUI3 cash notes', () => {
  it('offers the next round amounts above the bill', () => {
    expect(cashNotes(592)).toEqual([600, 1000]);
    expect(cashNotes(56)).toEqual([60, 100, 200, 500]);
    expect(cashNotes(1242)).toEqual([1250, 1300, 1400, 1500]);
    expect(cashNotes(99.5)).toEqual([100, 200, 500]);
  });

  it('never offers the exact amount, and nothing for no bill (neg)', () => {
    expect(cashNotes(500)).toEqual([600]);
    expect(cashNotes(100)).toEqual([200, 500]);
    expect(cashNotes(0)).toEqual([]);
    expect(cashNotes(-5)).toEqual([]);
    expect(cashNotes(NaN)).toEqual([]);
  });
});
