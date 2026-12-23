import { describe, it, expect } from 'vitest';
import { addLine, billTotals } from './retailBill';

// P6-05b (Mahesh, 15 Dec 2026): a scanned product goes on the bill at today's price when an owner's price rule lowers it.
const SOAP = { id: 7, name: 'Lifebuoy Soap 100 g', localName: null, unit: 'piece', mrp: 40, sellingPrice: 38, todayPrice: 36.8, priceRule: 'Soap week' };

describe("today's price on the counter", () => {
  it('prices a new line at the rule price and keeps it when scanned again', () => {
    let lines = addLine([], SOAP, 1);
    lines = addLine(lines, SOAP, 2);
    expect(lines).toEqual([{ productId: 7, name: 'Lifebuoy Soap 100 g', localName: null, unit: 'piece', mrp: 40, price: 36.8, quantity: 3 }]);
    expect(billTotals(lines, null).gross).toBe(110.4);
    expect(billTotals(lines, null).total).toBe(110);
  });

  it('uses the selling price when no rule lowers it (negative)', () => {
    expect(addLine([], { ...SOAP, todayPrice: null }, 1)[0].price).toBe(38);
    expect(addLine([], { ...SOAP, todayPrice: undefined }, 1)[0].price).toBe(38);
  });
});
