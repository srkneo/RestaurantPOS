import { describe, it, expect } from 'vitest';
import { offerSaving, offersByProduct, dealOf, offerBody } from './retailOffers';

// RTL11b (Mahesh, 15 Dec 2026): the same offer maths as the server (RetailOffers.SavingOf) and the form checks.
const BUY_2_GET_1 = { id: 1, kind: 'buyget', productId: 7, buy: 2, free: 1, price: null, isActive: true };
const THREE_FOR_100 = { id: 2, kind: 'multi', productId: 8, buy: 3, free: 0, price: 100, isActive: true };
const SOAP = { id: 7, name: 'Lux Soap 100 g', unit: 'piece', sellingPrice: 35 };
const SUGAR = { id: 9, name: 'Sugar loose', unit: 'kg', sellingPrice: 52 };

describe('offer saving', () => {
  it('counts whole groups only, like the server', () => {
    expect(offerSaving(BUY_2_GET_1, 35, 2)).toBe(0);
    expect(offerSaving(BUY_2_GET_1, 35, 3)).toBe(35);
    expect(offerSaving(BUY_2_GET_1, 35, 7)).toBe(70);
    expect(offerSaving(THREE_FOR_100, 35, 2)).toBe(0);
    expect(offerSaving(THREE_FOR_100, 35, 7)).toBe(10);
  });

  it('gives nothing without an offer, at a price at or below the offer, or for no pieces', () => {
    expect(offerSaving(null, 35, 9)).toBe(0);
    expect(offerSaving(THREE_FOR_100, 33, 6)).toBe(0);
    expect(offerSaving(BUY_2_GET_1, 35, 0)).toBe(0);
  });

  it('maps the offers that are on by product and words the deal', () => {
    const map = offersByProduct([BUY_2_GET_1, { ...THREE_FOR_100, isActive: false }]);
    expect(Object.keys(map)).toEqual(['7']);
    expect(dealOf(BUY_2_GET_1)).toEqual({ key: 'retail.offers.dealBuyGet', values: { buy: 2, free: 1 } });
    expect(dealOf(THREE_FOR_100)).toEqual({ key: 'retail.offers.dealMulti', values: { buy: 3, price: '100.00' } });
  });
});

describe('offer form', () => {
  it('builds the body for both kinds', () => {
    expect(offerBody({ name: ' Buy 2 get 1 ', kind: 'buyget', buy: '2', free: '1', price: '', isActive: true }, SOAP))
      .toEqual({ body: { name: 'Buy 2 get 1', kind: 'buyget', productId: 7, buy: 2, free: 1, price: null, isActive: true } });
    expect(offerBody({ name: '3 for 100', kind: 'multi', buy: '3', free: '1', price: '100', isActive: true }, SOAP))
      .toEqual({ body: { name: '3 for 100', kind: 'multi', productId: 7, buy: 3, free: 0, price: 100, isActive: true } });
  });

  it('refuses a missing name, no product, loose goods and bad numbers', () => {
    const good = { name: 'Deal', kind: 'buyget', buy: '2', free: '1', price: '', isActive: true };
    expect(offerBody({ ...good, name: '  ' }, SOAP)).toEqual({ error: 'retail.offers.nameNeeded' });
    expect(offerBody(good, null)).toEqual({ error: 'retail.offers.pickProduct' });
    expect(offerBody(good, SUGAR)).toEqual({ error: 'retail.offers.loose' });
    expect(offerBody({ ...good, free: '0' }, SOAP)).toEqual({ error: 'retail.offers.buyFreeRange' });
    expect(offerBody({ ...good, buy: '1.5' }, SOAP)).toEqual({ error: 'retail.offers.buyFreeRange' });
    expect(offerBody({ ...good, buy: '100' }, SOAP)).toEqual({ error: 'retail.offers.buyFreeRange' });
    expect(offerBody({ ...good, kind: 'percent' }, SOAP)).toEqual({ error: 'retail.offers.pickKind' });
    const multi = { ...good, kind: 'multi', buy: '3', price: '100' };
    expect(offerBody({ ...multi, buy: '1' }, SOAP)).toEqual({ error: 'retail.offers.multiRange' });
    expect(offerBody({ ...multi, price: '' }, SOAP)).toEqual({ error: 'retail.offers.priceNeeded' });
    expect(offerBody({ ...multi, price: '99.999' }, SOAP)).toEqual({ error: 'retail.offers.priceNeeded' });
    expect(offerBody({ ...multi, price: '105' }, SOAP)).toEqual({ error: 'retail.offers.priceTooHigh', values: { buy: 3, now: '105.00' } });
    // Switching an old offer off is allowed even when the price has caught up with it.
    expect(offerBody({ ...multi, price: '105', isActive: false }, SOAP).body).toMatchObject({ price: 105, isActive: false });
  });
});
