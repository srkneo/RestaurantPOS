import { describe, it, expect } from 'vitest';
import { addLine, addProblem, billTotals, discountOf, isLoose, linesFromBill, parseScan, paymentCheck, quantityProblem, requestLines, roundBill } from './retailBill';

// RTL04 (Mahesh, 15 Dec 2026): grocery counter maths, matching the server's RetailPricing.
const ATTA = { id: 1, name: 'Atta 5 kg', unit: 'pack', mrp: 310, sellingPrice: 289 };
const SOAP = { id: 2, name: 'Soap', unit: 'piece', mrp: 40, sellingPrice: 35 };
const SUGAR = { id: 3, name: 'Sugar loose', localName: 'ખાંડ', unit: 'kg', mrp: 52, sellingPrice: 52 };

describe('scanning', () => {
  it('reads a quantity before a star', () => {
    expect(parseScan(' 8901030865275 ')).toEqual({ quantity: 1, code: '8901030865275' });
    expect(parseScan('3*SOAP1')).toEqual({ quantity: 3, code: 'SOAP1' });
    expect(parseScan('0.750 * sug1')).toEqual({ quantity: 0.75, code: 'sug1' });
    expect(parseScan('Tata salt')).toEqual({ quantity: 1, code: 'Tata salt' });
  });

  it('keeps a star with no number as part of the text (negative)', () => {
    expect(parseScan('*SOAP1')).toEqual({ quantity: 1, code: '*SOAP1' });
    expect(parseScan('0*SOAP1')).toEqual({ quantity: 1, code: '0*SOAP1' });
    expect(parseScan('10X20')).toEqual({ quantity: 1, code: '10X20' });
  });

  it('adds to the same line and puts a new product on top', () => {
    let lines = addLine([], ATTA);
    lines = addLine(lines, SOAP, 2);
    lines = addLine(lines, ATTA);
    expect(lines.map((l) => [l.name, l.quantity])).toEqual([['Soap', 2], ['Atta 5 kg', 2]]);
    lines = addLine(lines, SUGAR, 0.25);
    lines = addLine(lines, SUGAR, 0.5);
    expect(lines[0]).toMatchObject({ name: 'Sugar loose', localName: 'ખાંડ', quantity: 0.75, price: 52 });
    expect(requestLines(lines)).toEqual([{ productId: 1, quantity: 2 }, { productId: 2, quantity: 2 }, { productId: 3, quantity: 0.75 }]);
    expect(linesFromBill({ lines: requestLines(lines).map((l) => ({ ...l, name: 'x', unit: 'pack', mrp: 1, price: 1 })) }).map((l) => l.productId)).toEqual([3, 2, 1]);
  });

  it('refuses half a packet, four decimals and zero (negative)', () => {
    expect(isLoose('kg')).toBe(true);
    expect(isLoose('pack')).toBe(false);
    expect(quantityProblem(SOAP, 1.5)).toBe('retail.billing.wholeQty');
    // GAP03b: a pack says packs; a scan of the same product again checks the line as it would be.
    expect(quantityProblem(ATTA, 1.5)).toBe('retail.billing.wholePacks');
    const big = addLine([], SOAP, 9998);
    expect(addProblem(big, SOAP, 1)).toBeNull();
    expect(addProblem(big, SOAP, 2)).toBe('retail.billing.badQty');
    expect(addProblem(big, SUGAR, 2)).toBeNull();
    expect(addProblem([], SOAP, 1.5)).toBe('retail.billing.wholeQty');
    expect(quantityProblem(SUGAR, 0.1234)).toBe('retail.billing.threeDecimals');
    expect(quantityProblem(SUGAR, 0)).toBe('retail.billing.badQty');
    expect(quantityProblem(SUGAR, 'abc')).toBe('retail.billing.badQty');
    expect(quantityProblem(SUGAR, 1.25)).toBeNull();
    expect(quantityProblem(SOAP, 12)).toBeNull();
  });
});

describe('bill totals', () => {
  const cart = () => addLine(addLine(addLine([], ATTA, 2), SOAP, 3), SUGAR, 0.75);

  it('matches the server: rounded to the rupee and saving against MRP', () => {
    expect(billTotals(cart(), null)).toEqual({ count: 3, gross: 722, mrpTotal: 779, discount: 0, roundOff: 0, total: 722, saving: 57 });
  });

  it('takes the owner discount with its cap', () => {
    const senior = { percent: 5, maxAmount: 50 };
    expect(billTotals(cart(), senior)).toEqual({ count: 3, gross: 722, mrpTotal: 779, discount: 36.1, roundOff: 0.1, total: 686, saving: 93 });
    expect(discountOf(2000, { percent: 10, maxAmount: 50 })).toBe(50);
    expect(discountOf(2000, { percent: 10, maxAmount: null })).toBe(200);
    expect(billTotals([], senior).total).toBe(0);
  });

  // GAP03b (Mahesh, 15 Dec 2026): rounding up never takes the bill above the MRP total, like the server.
  it('never rounds the bill up above the MRP total', () => {
    const sugar = { id: 9, name: 'Sugar', unit: 'kg', mrp: 44, sellingPrice: 44 };
    expect(billTotals(addLine([], sugar, 0.375), null)).toEqual({ count: 1, gross: 16.5, mrpTotal: 16.5, discount: 0, roundOff: -0.5, total: 16, saving: 0.5 });
    const cheaper = { ...sugar, mrp: 48 };
    expect(billTotals(addLine([], cheaper, 0.375), null).total).toBe(17);
    expect(roundBill(16.5, 16.5)).toBe(16);
    expect(roundBill(16.5, 18)).toBe(17);
    expect(roundBill(16.4, 16.4)).toBe(16);
    expect(roundBill(16, 16)).toBe(16);
    expect(roundBill(0, 0)).toBe(0);
  });

  it('gives change from cash and refuses UPI above the bill or too little money (negative)', () => {
    expect(paymentCheck(686, '500', '200')).toEqual({ cash: 500, upi: 200, change: 14 });
    expect(paymentCheck(686, '', '686')).toEqual({ cash: 0, upi: 686, change: 0 });
    expect(paymentCheck(686, '0', '700')).toEqual({ problem: 'retail.billing.upiTooMuch' });
    expect(paymentCheck(686, '600', '')).toEqual({ problem: 'retail.billing.short', short: 86 });
    expect(paymentCheck(686, '-5', '700')).toEqual({ problem: 'retail.billing.badAmount' });
    expect(paymentCheck(686, 'ten', '')).toEqual({ problem: 'retail.billing.badAmount' });
  });

  it('turns a held bill back into lines, newest on top', () => {
    const lines = linesFromBill({ lines: [{ productId: 1, name: 'Atta 5 kg', unit: 'pack', mrp: 310, price: 289, quantity: 2 }, { productId: 2, name: 'Soap', unit: 'piece', mrp: 40, price: 35, quantity: 1 }] });
    expect(lines.map((l) => l.productId)).toEqual([2, 1]);
    expect(lines[1]).toMatchObject({ price: 289, quantity: 2, localName: null });
  });
});
