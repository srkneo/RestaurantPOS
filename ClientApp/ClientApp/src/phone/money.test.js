import { describe, expect, it } from 'vitest';
import cases from './money-cases.json';
import { divide, paise, shareDiscount, taxSummary, workOutBill } from './money.js';

// money-cases.json: 500 bills worked out by the server (PhoneMoneyCasesTests.cs checks the same file). The phone must give the same paise.
const workOut = (c) => workOutBill({
  lines: c.lines.map(([quantity, price, rate]) => ({ name: 'x', quantity, price, rate })), taxMode: c.mode, included: c.included, discount: c.discount,
  charges: [{ kind: 'Packing', name: 'Packing charge', amount: c.packing }, { kind: 'Delivery', name: 'Delivery charge', amount: c.delivery }],
});

describe('bill money on the phone', () => {
  it('gives the same bill as the server for all 500 cases, to the paisa', () => {
    expect(cases).toHaveLength(500);
    cases.forEach((c, i) => {
      const r = workOut(c);
      const got = { items: r.itemsTotal, taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, roundOff: r.roundOff, total: r.total, rows: [...r.lines, ...r.charges].map((l) => [l.discount, l.taxable, l.cgst]) };
      expect(got, `case ${i}`).toEqual(c.want);
    });
  });

  it('always adds up: taxable, GST and round off make the total, and the shares make the discount', () => {
    cases.forEach((c) => {
      const r = workOut(c);
      expect(r.taxable + r.cgst + r.sgst + r.roundOff).toBe(r.total);
      expect(r.lines.reduce((sum, l) => sum + l.discount, 0)).toBe(c.discount);
      expect(Math.abs(r.roundOff)).toBeLessThanOrEqual(50);
    });
  });

  it.each([[1.005, 101], [0.1, 10], [19.99, 1999], [-2.345, -235], [0, 0], [100000, 10000000], ['12.50', 1250], [1e-7, 0]])('%s rupees is %s paise', (rupees, want) => expect(paise(rupees)).toBe(want));
  it.each(['abc', NaN, Infinity, undefined, {}])('%s is not an amount', (value) => expect(paise(value)).toBeNaN());
  it('rounds half away from zero, also below zero', () => expect([divide(5, 2), divide(-5, 2), divide(4, 3)]).toEqual([3, -3, 1]));
  it('gives the paise left over to the line that lost most', () => expect(shareDiscount([100, 100, 100], 100)).toEqual([34, 33, 33]));
  it('adds the GST summary by rate', () => {
    const r = workOut({ mode: 'Regular', included: false, discount: 0, packing: 0, delivery: 0, lines: [[1, 10000, 500], [2, 5000, 500], [1, 10000, 1800]] });
    expect(taxSummary(r.lines)).toEqual([{ rate: 500, taxable: 20000, cgst: 500, sgst: 500 }, { rate: 1800, taxable: 10000, cgst: 900, sgst: 900 }]);
  });

  it('refuses an empty bill, a discount above the bill or below zero, and a charge below zero', () => {
    const bill = { lines: [{ name: 'Chai', quantity: 1, price: 2000, rate: 500 }], taxMode: 'Regular', included: true };
    expect(() => workOutBill({ ...bill, lines: [] })).toThrow('at least one item');
    expect(() => workOutBill({ ...bill, discount: 2001 })).toThrow('between 0 and the items total');
    expect(() => workOutBill({ ...bill, discount: -1 })).toThrow('between 0 and the items total');
    expect(() => workOutBill({ ...bill, charges: [{ kind: 'Packing', name: 'P', amount: -1 }] })).toThrow('below 0');
  });
});
