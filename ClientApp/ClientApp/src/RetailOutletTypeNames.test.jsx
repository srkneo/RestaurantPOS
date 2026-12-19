// @vitest-environment jsdom
// RTL06 (Mahesh, 15 Dec 2026): the grocery store or supermarket type has its name in English, Gujarati and Hindi, and
// the pricing page says the full plan covers it.
import { describe, it, expect } from 'vitest';
import { translate } from './i18n/I18nContext';
import { outletTypeName } from './admin/outletTypeName';
import en from './i18n/en.json';
import gu from './i18n/gu.json';
import hi from './i18n/hi.json';

describe('Grocery outlet type names (RTL06)', () => {
  it('has exact names in en, gu and hi', () => {
    expect(en['outletTypes.grocery']).toBe('Grocery store or supermarket');
    expect(gu['outletTypes.grocery']).toBe('કરિયાણાની દુકાન અથવા સુપરમાર્કેટ');
    expect(hi['outletTypes.grocery']).toBe('किराना स्टोर या सुपरमार्केट');
  });

  it('outletTypeName shows the grocery type in the chosen language', () => {
    expect(outletTypeName((key) => translate('gu', key), 'grocery', 'x')).toBe('કરિયાણાની દુકાન અથવા સુપરમાર્કેટ');
    expect(outletTypeName((key) => translate('en', key), 'grocery', 'x')).toBe('Grocery store or supermarket');
  });

  it('the full plan on the pricing page names grocery stores and supermarkets, and the shop plan does not', () => {
    expect(en['pricing.fullFor']).toContain('grocery store or supermarket');
    expect(gu['pricing.fullFor']).toContain('સુપરમાર્કેટ');
    expect(hi['pricing.fullFor']).toContain('सुपरमार्केट');
    expect(en['pricing.shopFor']).not.toContain('grocery');
  });
});
