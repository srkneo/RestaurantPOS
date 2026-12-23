import { describe, it, expect } from 'vitest';
import { BLANK_RULE, ruleBody, dealOfRule, targetOfRule, daysOfRule, priceToday, formOfRule } from './retailPriceRules';

// P6-05b (Mahesh, 15 Dec 2026): the owner's price rules, checked on the page before they are sent (RetailPriceRules.Check).
const SOAP = { id: 7, name: 'Lifebuoy Soap 100 g', mrp: 40, sellingPrice: 38 };

describe('price rule body', () => {
  it('sends a category rule as a percent off the MRP, with its days', () => {
    expect(ruleBody({ ...BLANK_RULE, name: ' Soap week ', scope: 'category', category: ' Soap ', percent: '8', startsOn: '2026-12-20', endsOn: '2026-12-27' }, null)).toEqual({
      body: {
        name: 'Soap week', scope: 'category', productId: null, category: 'Soap', brand: null, kind: 'percent', price: null, percent: 8,
        startsOn: '2026-12-20', endsOn: '2026-12-27', isActive: true,
      },
    });
  });

  it('sends a fixed price for one product and empty days as every day', () => {
    expect(ruleBody({ ...BLANK_RULE, name: 'Lifebuoy 35', kind: 'fixed', price: '35' }, SOAP).body).toEqual({
      name: 'Lifebuoy 35', scope: 'product', productId: 7, category: null, brand: null, kind: 'fixed', price: 35, percent: null,
      startsOn: null, endsOn: null, isActive: true,
    });
    expect(ruleBody({ ...BLANK_RULE, name: 'Lifebuoy', scope: 'brand', brand: 'Lifebuoy', percent: '5' }, null).body.brand).toBe('Lifebuoy');
  });

  it('refuses rules the server would refuse (negative)', () => {
    expect(ruleBody({ ...BLANK_RULE, name: ' ' }, SOAP)).toEqual({ error: 'retail.rules.nameNeeded' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', percent: '8' }, null)).toEqual({ error: 'retail.rules.pickProduct' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', scope: 'category', percent: '8' }, null)).toEqual({ error: 'retail.rules.categoryNeeded' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', scope: 'brand', percent: '8' }, null)).toEqual({ error: 'retail.rules.brandNeeded' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', scope: 'shelf', percent: '8' }, null)).toEqual({ error: 'retail.rules.pickScope' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', scope: 'category', category: 'Soap', kind: 'fixed', price: '30' }, null)).toEqual({ error: 'retail.rules.fixedOneProduct' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', kind: 'fixed', price: '0' }, SOAP)).toEqual({ error: 'retail.rules.badPrice' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', kind: 'fixed', price: '35.555' }, SOAP)).toEqual({ error: 'retail.rules.badPrice' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', kind: 'fixed', price: '41' }, SOAP)).toEqual({ error: 'retail.rules.overMrp', values: { mrp: '40.00' } });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', kind: 'fixed', price: '38' }, SOAP)).toEqual({ error: 'retail.rules.notLower', values: { price: '38.00' } });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', percent: '0' }, SOAP)).toEqual({ error: 'retail.rules.badPercent', values: { max: 90 } });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', percent: '95' }, SOAP)).toEqual({ error: 'retail.rules.badPercent', values: { max: 90 } });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', kind: 'free' }, SOAP)).toEqual({ error: 'retail.rules.pickKind' });
    expect(ruleBody({ ...BLANK_RULE, name: 'X', percent: '8', startsOn: '2026-12-27', endsOn: '2026-12-20' }, SOAP)).toEqual({ error: 'retail.rules.badDays' });
  });

  it('lets a rule be switched off even when its price is no longer below the selling price', () => {
    expect(ruleBody({ ...BLANK_RULE, name: 'X', kind: 'fixed', price: '38', isActive: false }, SOAP).body.isActive).toBe(false);
    // An edited rule knows only the product's id and name; the server checks the prices.
    expect(ruleBody({ ...BLANK_RULE, name: 'X', kind: 'fixed', price: '38' }, { id: 7, name: 'Lifebuoy Soap 100 g' }).body.price).toBe(38);
  });
});

describe('price rule words', () => {
  const RULE = {
    id: 1, name: 'Soap week', scope: 'category', productId: null, productName: null, category: 'Soap', brand: null, kind: 'percent', price: null, percent: 8,
    startsOn: '2026-12-20', endsOn: null, isActive: true, state: 'later', products: 2,
  };

  it('says what the rule takes off, what it is for and its days', () => {
    expect(dealOfRule(RULE)).toEqual({ key: 'retail.rules.dealPercent', values: { percent: 8 } });
    expect(dealOfRule({ ...RULE, kind: 'fixed', price: 35 })).toEqual({ key: 'retail.rules.dealFixed', values: { price: '35.00' } });
    expect(targetOfRule(RULE)).toEqual({ key: 'retail.rules.forCategory', values: { name: 'Soap' } });
    expect(targetOfRule({ ...RULE, scope: 'brand', brand: 'Dove' })).toEqual({ key: 'retail.rules.forBrand', values: { name: 'Dove' } });
    expect(targetOfRule({ ...RULE, scope: 'product', productName: 'Atta' })).toEqual({ key: 'retail.rules.forProduct', values: { name: 'Atta' } });
    expect(daysOfRule(RULE)).toEqual({ key: 'retail.rules.daysFrom', values: { from: '2026-12-20' } });
    expect(daysOfRule({ ...RULE, endsOn: '2026-12-27' })).toEqual({ key: 'retail.rules.daysFromTo', values: { from: '2026-12-20', to: '2026-12-27' } });
    expect(daysOfRule({ ...RULE, startsOn: null, endsOn: '2026-12-27' })).toEqual({ key: 'retail.rules.daysUntil', values: { to: '2026-12-27' } });
    expect(daysOfRule({ ...RULE, startsOn: null })).toEqual({ key: 'retail.rules.daysAll', values: {} });
    expect(formOfRule(RULE)).toEqual({ ...BLANK_RULE, name: 'Soap week', scope: 'category', category: 'Soap', percent: '8', startsOn: '2026-12-20' });
  });

  it("uses today's price when a rule lowers it, else the selling price", () => {
    expect(priceToday({ sellingPrice: 38, todayPrice: 36.8 })).toBe(36.8);
    expect(priceToday({ sellingPrice: 38, todayPrice: null })).toBe(38);
    expect(priceToday({ sellingPrice: 38 })).toBe(38);
  });
});
