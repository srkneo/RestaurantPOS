import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// COMP2 (Mahesh, 19 Dec 2026): on the printed bill "Complimentary (guest) 40.00" stood among the amounts and looked added.
// It is now a note above the Sub total that says the value was given free.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
const receipt = read('./BillReceipt.jsx');
const en = JSON.parse(read('../i18n/en.json'));

describe('COMP2 complimentary note on the bill', () => {
  it('the free value is a note above the Sub total', () => {
    const note = receipt.indexOf('data-testid="bill-comp-row"');
    expect(note).toBeGreaterThan(-1);
    expect(receipt.slice(receipt.lastIndexOf('<div', note), note)).toContain('receipt-note');
    expect(note).toBeLessThan(receipt.indexOf("t('print.subtotal')"));
    expect(en['print.complimentary']).toMatch(/^Given free/);
  });

  it('negative: it is no longer a row among the amounts', () => {
    expect(receipt).not.toContain('<div className="receipt-row" data-testid="bill-comp-row">');
  });
});
