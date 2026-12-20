import { describe, expect, it } from 'vitest';
import { addToSheet, barRuns, copiesOf, ean13Bars, isEan13, labelOf, sheetLabels } from './retailLabels';

const ATTA = { id: 1, name: 'Aashirvaad Atta 5kg', localName: 'આશીર્વાદ આટો', mrp: 310, sellingPrice: 289, unit: 'pack', barcodes: ['8901030865275'], shortCode: null };
const SUGAR = { id: 2, name: 'Sugar loose', localName: null, mrp: 48, sellingPrice: 48, unit: 'kg', barcodes: [], shortCode: 'SUG' };

describe('shelf label helpers', () => {
  it('checks EAN-13 codes and draws their 95 bars', () => {
    expect(isEan13('4006381333931')).toBe(true);
    expect(isEan13('4006381333932')).toBe(false);
    expect(isEan13('400638133393')).toBe(false);
    expect(ean13Bars('4006381333931')).toBe('10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101');
    expect(ean13Bars('8901030865275')).toBe('10100010110100111001100101001110100001000110101010100100010100001001110110110010001001001110101');
    expect(ean13Bars('ABC')).toBeNull();
    expect(barRuns('0110111')).toEqual([[1, 2], [4, 3]]);
  });

  it('shows the price, the MRP saving, per kg for loose goods and the barcode', () => {
    expect(labelOf(ATTA)).toMatchObject({ name: 'Aashirvaad Atta 5kg', price: 289, mrp: 310, saving: 21, perUnit: null, barcode: '8901030865275', code: null });
    expect(labelOf(SUGAR)).toMatchObject({ saving: 0, perUnit: 'kg', barcode: null, code: 'SUG' });
  });

  it('builds the sheet with copies and refuses wrong counts', () => {
    let sheet = addToSheet([], ATTA);
    sheet = addToSheet(sheet, ATTA);
    sheet = addToSheet(sheet, SUGAR);
    expect(sheet.map((row) => row.copies)).toEqual(['2', '1']);
    expect(sheetLabels(sheet).labels).toHaveLength(3);
    expect(copiesOf('0').error).toBe('retail.labels.badCopies');
    expect(copiesOf('51').error).toBe('retail.labels.badCopies');
    expect(copiesOf('2.5').error).toBe('retail.labels.badCopies');
    expect(sheetLabels([{ product: ATTA, copies: 'x' }])).toEqual({ error: 'retail.labels.badCopies', name: 'Aashirvaad Atta 5kg' });
    expect(sheetLabels([])).toEqual({ error: 'retail.labels.empty' });
    const many = [1, 2, 3, 4, 5].map((id) => ({ product: { ...ATTA, id }, copies: '50' }));
    expect(sheetLabels(many)).toEqual({ error: 'retail.labels.tooMany' });
  });
});
