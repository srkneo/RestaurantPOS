import { describe, it, expect } from 'vitest';
import { billTotals, lineTotal } from './retailBill';
import { withOffers, offersByProduct } from './retailOffers';

// RTL11c (Mahesh, 15 Dec 2026): the counter's live total takes each line's offer off before the shop discount,
// the same as RetailPricing.Fill on the server.
const ATTA = { productId: 1, name: 'Atta 5 kg', unit: 'pack', mrp: 310, price: 289, quantity: 2 };
const SOAP = { productId: 2, name: 'Lux Soap 100 g', unit: 'piece', mrp: 40, price: 35, quantity: 3 };
const SUGAR = { productId: 3, name: 'Sugar loose', unit: 'kg', mrp: 52, price: 52, quantity: 0.75 };
const OFFERS = offersByProduct([
  { id: 5, name: 'Buy 2 get 1', kind: 'buyget', productId: 2, buy: 2, free: 1, price: null, isActive: true },
  { id: 6, name: '2 for 560', kind: 'multi', productId: 1, buy: 2, free: 0, price: 560, isActive: false },
]);

describe('offers on the counter total', () => {
  it('marks the line that has an offer and takes it off the line', () => {
    const priced = withOffers([SOAP, ATTA, SUGAR], OFFERS);
    expect(priced[0]).toMatchObject({ offerName: 'Buy 2 get 1', offerSaving: 35 });
    expect(priced[1]).toMatchObject({ offerName: null, offerSaving: 0 });
    expect(lineTotal(priced[0])).toBe(70);
    expect(lineTotal(SOAP)).toBe(105);
  });

  it('gives the same bill as the server, with the discount shared after the offer', () => {
    const totals = billTotals(withOffers([ATTA, SOAP, SUGAR], OFFERS), { percent: 5, maxAmount: 50 });
    expect(totals).toMatchObject({ gross: 687, discount: 34.35, total: 653, roundOff: 0.35, mrpTotal: 779, saving: 126 });
  });

  it('leaves a line with too few pieces, or no offers at all, as it was', () => {
    expect(withOffers([{ ...SOAP, quantity: 2 }], OFFERS)[0].offerSaving).toBe(0);
    expect(billTotals(withOffers([ATTA, SOAP, SUGAR], {}), null).total).toBe(722);
    expect(billTotals(withOffers([ATTA, SOAP, SUGAR], undefined), null).total).toBe(722);
  });
});
