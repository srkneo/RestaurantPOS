import { describe, it, expect } from 'vitest';
import { STARTER_GROUPS, priceSheetUrl, starterGroupLabel, uploadProblem } from './retailStarter';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';

// P6-06b (Mahesh, 15 Dec 2026): helpers for the starter products and the price sheet.
describe('starter product helpers', () => {
  it('has a label for every group in English, Gujarati and Hindi', () => {
    expect(STARTER_GROUPS).toHaveLength(15);
    for (const key of STARTER_GROUPS) {
      for (const lang of [en, gu, hi]) expect(lang[`retail.starter.group.${key}`]).toBeTruthy();
    }
    expect(starterGroupLabel((k) => en[k], { key: 'dal', name: 'x' })).toBe('Dal and pulses');
  });

  it("falls back to the server's name for a group the screen does not know (negative)", () => {
    expect(starterGroupLabel((k) => en[k], { key: 'toys', name: 'Toys' })).toBe('Toys');
  });

  it('builds the price sheet links', () => {
    expect(priceSheetUrl(false)).toBe('/api/retail/products/price-sheet.csv');
    expect(priceSheetUrl(true)).toBe('/api/retail/products/price-sheet.csv?waiting=true');
  });

  it('reads a refused upload, and copes with a body that has no rows (negative)', () => {
    expect(uploadProblem({ message: 'Nothing was changed.', rows: ['Row 2: x', 5], more: 3 }, 'Error')).toEqual({ message: 'Nothing was changed.', rows: ['Row 2: x'], more: 3 });
    expect(uploadProblem(null, 'Something went wrong.')).toEqual({ message: 'Something went wrong.', rows: [], more: 0 });
    expect(uploadProblem({ message: 'The file is empty.', more: -1 }, 'x')).toEqual({ message: 'The file is empty.', rows: [], more: 0 });
  });
});
