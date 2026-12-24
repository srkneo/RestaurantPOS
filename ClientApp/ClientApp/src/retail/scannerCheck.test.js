import { describe, expect, it } from 'vitest';
import { checkDigitFits, judgeScan } from './scannerCheck';

const keys = (text, gap = 8) => [...text].map((key, at) => ({ key, time: 1000 + at * gap }));
const kind = (text, end = 'Enter', gap = 8) => judgeScan(keys(text, gap), end)?.kind;

describe('SCAN1 what a scanner sends', () => {
  it('a quick code that ends with Enter is good', () => {
    expect(judgeScan(keys('8901000000019'), 'Enter')).toMatchObject({ kind: 'good', code: '8901000000019', speed: 8 });
    expect(kind('96385074')).toBe('good');
    expect(kind('SHELF-000123')).toBe('good');
  });

  it('says that Enter is missing or that Tab comes instead', () => {
    expect(kind('8901000000019', null)).toBe('noEnter');
    expect(kind('8901000000019', 'Tab')).toBe('tab');
  });

  it('knows another keyboard language, extra signs in front and a wrong last digit', () => {
    expect(kind('૮૯૦૧૦૦૦૦૦૦૦૧૯')).toBe('language');
    expect(kind('८९०१०००००००१९')).toBe('language');
    expect(kind(']E08901000000019')).toBe('prefix');
    expect(kind('8901000000018')).toBe('digit');
  });

  it('a slow scanner or a short code works only in the scan box', () => {
    expect(kind('8901000000019', 'Enter', 70)).toBe('boxOnly');
    expect(kind('10101')).toBe('boxOnly');
  });

  it('typing by hand is not a scanner, and Enter alone is nothing', () => {
    expect(kind('8901000000019', 'Enter', 180)).toBe('typed');
    expect(kind('12')).toBe('typed');
    expect(judgeScan([], 'Enter')).toBeNull();
    expect(judgeScan([{ key: 'Shift', time: 1 }], 'Enter')).toBeNull();
  });

  it('checks the last digit of 8, 12 and 13 digit codes only', () => {
    expect(checkDigitFits('036000291452')).toBe(true);
    expect(checkDigitFits('036000291453')).toBe(false);
    expect(checkDigitFits('12345')).toBe(true);
  });
});
