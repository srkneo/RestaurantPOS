import { describe, it, expect } from 'vitest';
import { addYears, batchFields, withBatches, statusKey, daysText, batchesUrl, newBatchBody } from './retailBatches';

// P7-04b (Mahesh, 15 Dec 2026): batch numbers and expiry dates on grocery supplier bills.
describe('retail batches', () => {
  it('checks the batch number and expiry typed on a bill line', () => {
    expect(addYears('2026-12-15', 10)).toBe('2036-12-15');
    expect(batchFields('', '', '2026-12-15')).toEqual({ value: {} });
    expect(batchFields(' B12 ', '2027-03-01', '2026-12-15')).toEqual({ value: { batchNo: 'B12', expiryDate: '2027-03-01' } });
    expect(batchFields('', '2027-03-01', '2026-12-15')).toEqual({ value: { batchNo: null, expiryDate: '2027-03-01' } });
    expect(batchFields('B12', '', '2026-12-15')).toEqual({ error: 'retail.batch.expiryNeeded' });
    expect(batchFields('x'.repeat(41), '2027-03-01', '2026-12-15')).toEqual({ error: 'retail.batch.batchLong' });
    expect(batchFields('B1', '2026-12-14', '2026-12-15')).toEqual({ error: 'retail.batch.expiryBefore' });
    expect(batchFields('B1', '2036-12-16', '2026-12-15')).toEqual({ error: 'retail.batch.expiryFar' });
    expect(batchFields('B1', '2036-12-15', '2026-12-15').value.expiryDate).toBe('2036-12-15');
  });

  it('adds batches to a bill body and keeps lines without one as they were', () => {
    const lines = [
      { productId: 7, batchNo: 'A1', expiryDate: '2027-01-10' },
      { productId: 8 },
      { productId: 9, batchNo: 'C3', expiryDate: '2026-12-01' },
    ];
    const body = { billDate: '2026-12-15', lines: [{ productId: 7, quantity: 2 }, { productId: 8, quantity: 1 }] };
    expect(withBatches({ body }, lines)).toEqual({ body: { billDate: '2026-12-15', lines: [
      { productId: 7, quantity: 2, batchNo: 'A1', expiryDate: '2027-01-10' },
      { productId: 8, quantity: 1 },
    ] } });
    const bad = { body: { billDate: '2026-12-15', lines: [{ productId: 7, quantity: 2 }, { productId: 9, quantity: 1 }] } };
    expect(withBatches(bad, lines)).toEqual({ error: 'retail.batch.expiryBefore', vars: { line: 3 } });
    expect(withBatches({ error: 'retail.purchases.noLines' }, lines)).toEqual({ error: 'retail.purchases.noLines' });
  });

  it('words the days left and builds the list address', () => {
    expect(statusKey('expired')).toBe('retail.batch.status.expired');
    expect(statusKey('soon')).toBe('retail.batch.status.soon');
    expect(statusKey('weird')).toBe('retail.batch.status.ok');
    expect(daysText(0)).toEqual({ key: 'retail.batch.today' });
    expect(daysText(-4)).toEqual({ key: 'retail.batch.ago', vars: { count: 4 } });
    expect(daysText(3)).toEqual({ key: 'retail.batch.left', vars: { count: 3 } });
    expect(batchesUrl(30, false, '')).toBe('/api/retail/batches?days=30');
    expect(batchesUrl(7, true, ' curd ')).toBe('/api/retail/batches?days=7&all=true&q=curd');
  });

  it('builds a batch for stock on the shelf and refuses one without expiry', () => {
    expect(newBatchBody(5, ' E1 ', '2026-12-10', 4)).toEqual({ body: { productId: 5, batchNo: 'E1', expiryDate: '2026-12-10', quantity: 4 } });
    expect(newBatchBody(5, 'E1', '', 4)).toEqual({ error: 'retail.batch.expiryNeeded' });
    expect(newBatchBody(5, 'x'.repeat(41), '2026-12-10', 4)).toEqual({ error: 'retail.batch.batchLong' });
  });
});
