import { describe, it, expect } from 'vitest';
import { scanBody, signedQty, takeTitle, sortLines } from './retailStockTake';

// P7-02b (Mahesh, 15 Dec 2026): stock take helpers.
const t = (key, vars = {}) => `${key}${Object.entries(vars).map(([k, v]) => ` ${k}=${v}`).join('')}`;

describe('stock take helpers', () => {
  it('reads a scan with or without a quantity', () => {
    expect(scanBody(' 8901058000290 ', '')).toEqual({ body: { code: '8901058000290', quantity: null } });
    expect(scanBody('SUG', '0.750')).toEqual({ body: { code: 'SUG', quantity: 0.75 } });
    expect(scanBody('SALT', '12')).toEqual({ body: { code: 'SALT', quantity: 12 } });
  });

  it('refuses an empty code and a wrong quantity (negative)', () => {
    expect(scanBody('  ', '2')).toEqual({ error: 'retail.take.typeCode' });
    expect(scanBody('SALT', '0')).toEqual({ error: 'retail.take.badQty' });
    expect(scanBody('SALT', '-1')).toEqual({ error: 'retail.take.badQty' });
    expect(scanBody('SALT', '1.2345')).toEqual({ error: 'retail.take.badQty' });
    expect(scanBody('SALT', 'two')).toEqual({ error: 'retail.take.badQty' });
    expect(scanBody('SALT', '100001')).toEqual({ error: 'retail.take.badQty' });
  });

  it('shows a difference with its sign', () => {
    expect(signedQty(2, 'pack')).toBe('+2');
    expect(signedQty(-0.5, 'kg')).toBe('-0.500');
    expect(signedQty(0, 'piece')).toBe('0');
  });

  it('names a take with its category', () => {
    expect(takeTitle({ number: 3, category: null }, t)).toBe('retail.take.title number=3');
    expect(takeTitle({ number: 4, category: 'Dal' }, t)).toBe('retail.take.titleCategory number=4 category=Dal');
  });

  it('puts the biggest misses first', () => {
    const lines = [
      { name: 'Salt', difference: 0, value: 0 },
      { name: 'Oil', difference: -1, value: -150 },
      { name: 'Atta', difference: 2, value: 40 },
      { name: 'Biscuits', difference: 0, value: 0 },
    ];
    expect(sortLines(lines).map((l) => l.name)).toEqual(['Oil', 'Atta', 'Biscuits', 'Salt']);
    expect(lines[0].name).toBe('Salt');
  });
});
