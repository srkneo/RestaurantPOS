import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// SVC1 (Mahesh, 10 Dec 2026; CCPA guidelines 2022, Delhi High Court 2025): no screen, receipt or text ever adds or names a
// service charge. Tips stay separate from the bill.
const read = (path) => readFileSync(resolve(__dirname, path), 'utf8');
const CHARGE = /service[\s_-]*charge|surcharge|सेवा शुल्क|सर्विस चार्ज|સેવા શુલ્ક|સર્વિસ ચાર્જ/i;
const mentionsServiceCharge = (text) => CHARGE.test(text);

describe('SVC1 no service charge', () => {
  it('has no service charge text in en, gu or hi', () => {
    for (const lang of ['en', 'gu', 'hi']) {
      const texts = Object.entries(JSON.parse(read(`../i18n/${lang}.json`)));
      const found = texts.filter(([key, value]) => mentionsServiceCharge(key) || mentionsServiceCharge(String(value)));
      expect(found).toEqual([]);
    }
  });

  it('bill window, printed bill and public bill page never add a service charge', () => {
    for (const file of ['./BillDialog.jsx', '../print/BillReceipt.jsx', '../print/PublicBillPage.jsx']) {
      expect(mentionsServiceCharge(read(file))).toBe(false);
    }
  });

  it('the check finds a service charge under its usual names', () => {
    expect(mentionsServiceCharge('Service charge 10%')).toBe(true);
    expect(mentionsServiceCharge('serviceCharge')).toBe(true);
    expect(mentionsServiceCharge('service_charge')).toBe(true);
    expect(mentionsServiceCharge('Surcharge')).toBe(true);
    expect(mentionsServiceCharge('सेवा शुल्क')).toBe(true);
    expect(mentionsServiceCharge('સર્વિસ ચાર્જ')).toBe(true);
  });

  it('does not flag other uses of the word service', () => {
    expect(mentionsServiceCharge('Terms of service')).toBe(false);
    expect(mentionsServiceCharge('Open ESC/POS Print Service')).toBe(false);
    expect(mentionsServiceCharge('सेवा की शर्तें')).toBe(false);
  });
});
