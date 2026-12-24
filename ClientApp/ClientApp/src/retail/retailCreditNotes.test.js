import { describe, it, expect } from 'vitest';
import { creditNoteUrl, creditNotesCsvUrl, noteQty, refundKey, taxRows } from './retailCreditNotes';

// P7-05b (Mahesh, 15 Dec 2026): credit note helpers.
describe('credit note helpers', () => {
  it('builds the credit note and CSV addresses', () => {
    expect(creditNoteUrl(6)).toBe('/api/retail/returns/6/credit-note');
    expect(creditNotesCsvUrl({ from: '2026-12-01', to: '2026-12-15' })).toBe('/api/retail/returns/credit-notes/csv?from=2026-12-01&to=2026-12-15');
  });

  it('prints loose goods with 3 decimals and packs as whole numbers', () => {
    expect(noteQty({ unit: 'kg', quantity: 1.25 })).toBe('1.250');
    expect(noteQty({ unit: 'litre', quantity: 2 })).toBe('2.000');
    expect(noteQty({ unit: 'pack', quantity: 2 })).toBe('2');
  });

  it('keeps only GST rates with tax on them, and reads an unknown refund as cash (negative)', () => {
    const note = { taxes: [{ gstRate: 0, taxable: 50, cgst: 0, sgst: 0 }, { gstRate: 5, taxable: 98.57, cgst: 2.47, sgst: 2.46 }] };
    expect(taxRows(note)).toEqual([note.taxes[1]]);
    expect(taxRows({})).toEqual([]);
    expect(taxRows(null)).toEqual([]);
    expect(refundKey('upi')).toBe('retail.returns.refund.upi');
    expect(refundKey('khata')).toBe('retail.returns.refund.khata');
    expect(refundKey('wallet')).toBe('retail.returns.refund.cash');
  });
});
