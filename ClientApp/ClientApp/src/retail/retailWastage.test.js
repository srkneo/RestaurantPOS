import { describe, it, expect } from 'vitest';
import { WASTE_REASONS, guessReason, reasonKey, reasonShares, wastageCsvUrl, wastageUrl, writeOffBody } from './retailWastage';

// P7-03b (Mahesh, 15 Dec 2026): wastage helpers.
describe('wastage helpers', () => {
  it('builds the write-off with a reason and an optional note', () => {
    expect(WASTE_REASONS).toEqual(['expired', 'damaged', 'lost', 'own', 'other']);
    expect(writeOffBody(2, 'expired', '  ')).toEqual({ body: { quantity: 2, reason: 'expired', note: null } });
    expect(writeOffBody(1.5, 'other', ' Rat bite ')).toEqual({ body: { quantity: 1.5, reason: 'other', note: 'Rat bite' } });
  });

  it('refuses no reason, an unknown reason and other without a note (negative)', () => {
    expect(writeOffBody(2, '', 'x')).toEqual({ error: 'retail.waste.pickReason' });
    expect(writeOffBody(2, 'gift', 'x')).toEqual({ error: 'retail.waste.pickReason' });
    expect(writeOffBody(2, 'other', ' ')).toEqual({ error: 'retail.stock.reasonNeeded' });
  });

  it('guesses the kind of loss from the typed reason', () => {
    expect(guessReason('Expired')).toBe('expired');
    expect(guessReason('best before over')).toBe('expired');
    expect(guessReason('Broken pack')).toBe('damaged');
    expect(guessReason('Leaking')).toBe('damaged');
    expect(guessReason('Stolen from shelf')).toBe('lost');
    expect(guessReason('Tea for staff')).toBe('own');
    expect(guessReason('Given to temple')).toBe('other');
    expect(guessReason('  ')).toBe('other');
  });

  it('makes the report addresses and the reason labels', () => {
    expect(wastageUrl(null, '')).toBe('/api/retail/wastage');
    expect(wastageUrl({ from: '2026-12-01', to: '2026-12-15' }, 'expired')).toBe('/api/retail/wastage?from=2026-12-01&to=2026-12-15&reason=expired');
    expect(wastageCsvUrl({ from: '2026-12-15', to: '2026-12-15' }, '')).toBe('/api/retail/wastage/csv?from=2026-12-15&to=2026-12-15');
    expect(reasonKey('own')).toBe('retail.waste.reason.own');
    expect(reasonKey(null)).toBe('retail.waste.reason.other');
  });

  it('shows each reason as a share of the total', () => {
    expect(reasonShares([{ reason: 'expired', value: 150 }, { reason: 'damaged', value: 50 }], 200).map((r) => r.share)).toEqual([75, 25]);
    expect(reasonShares([{ reason: 'lost', value: 0 }], 0)[0].share).toBe(0);
  });
});
