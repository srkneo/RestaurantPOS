import { describe, it, expect } from 'vitest';
import { isScaleCode, scaleLabel, pluOf, prefixOf, valueOf } from './retailScale';

// P6-04b (Mahesh, 15 Dec 2026): weighing scale labels at the grocery counter.
describe('weighing scale labels', () => {
  it('makes a label with its check digit, as the server does', () => {
    expect(scaleLabel('21', 101, 750)).toBe('2100101007507');
    expect(scaleLabel('26', 101, 3100)).toHaveLength(13);
  });

  it('knows a code that may be a scale label of this shop', () => {
    const on = { scaleLabels: true, scalePrefix: '21', scaleValue: 'weight' };
    expect(isScaleCode('2100101007507', on)).toBe(true);
    expect(isScaleCode(' 2100101007507 ', on)).toBe(true);
    expect(isScaleCode('2400101007507', { ...on, scalePrefix: '24' })).toBe(true);
  });

  it('does not ask the server when labels are off or the code is another kind (negative)', () => {
    const on = { scaleLabels: true, scalePrefix: '21' };
    expect(isScaleCode('2100101007507', { ...on, scaleLabels: false })).toBe(false);
    expect(isScaleCode('2100101007507', null)).toBe(false);
    expect(isScaleCode('2200101007507', on)).toBe(false);
    expect(isScaleCode('8901000000019', on)).toBe(false);
    expect(isScaleCode('210010100750', on)).toBe(false);
    expect(isScaleCode('21001010075A7', on)).toBe(false);
  });

  it('falls back to start 21 and weight for unknown settings', () => {
    expect(prefixOf({ scalePrefix: '19' })).toBe('21');
    expect(prefixOf(undefined)).toBe('21');
    expect(valueOf({ scaleValue: 'count' })).toBe('weight');
    expect(valueOf({ scaleValue: 'price' })).toBe('price');
  });

  it('reads the PLU box and refuses what is not 1 to 99999 (negative)', () => {
    expect(pluOf('')).toEqual({ plu: null });
    expect(pluOf(' 101 ')).toEqual({ plu: 101 });
    expect(pluOf('00007')).toEqual({ plu: 7 });
    expect(pluOf('0')).toEqual({ error: 'retail.products.pluBad' });
    expect(pluOf('123456')).toEqual({ error: 'retail.products.pluBad' });
    expect(pluOf('1.5')).toEqual({ error: 'retail.products.pluBad' });
    expect(pluOf('TOM')).toEqual({ error: 'retail.products.pluBad' });
  });
});
