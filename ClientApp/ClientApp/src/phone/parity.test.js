import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { addressesIn, gapText, look, planOf, undecided } from '../../../../scripts/offline-gap.mjs';

// The list itself is not tested here: a new online feature must not stop anybody. The release message names it (check-versions.mjs).
describe('PARITY1 what the offline app does not have yet', () => {
  const now = look(path.resolve(process.cwd(), '../..'));

  it('reads the screens, the engine and the features of the server', () => {
    expect(now.used.length).toBeGreaterThan(150);
    expect(now.answered).toEqual(expect.arrayContaining(['/api/orders', '/api/bills/:n/payments', '/api/bills/find']));
    expect(now.features).not.toContain('shifts');
  });

  it('finds a new address without a decision, and only that (negative)', () => {
    const used = addressesIn("fetch(`/api/orders/${id}/gift-wrap`); fetch('/api/orders'); fetch('/api/wallet?x=1'); fetch(`/api/retail/new/${id}`); const API = '/api/shifts';");
    expect(undecided({ ...now, used })).toEqual(['/api/orders/:n/gift-wrap', '/api/wallet']);
    expect(gapText({ ...now, used, features: ['dentist'] })).toBe('\nNew online and not decided for the offline Android app: dentist, /api/orders/:n/gift-wrap, /api/wallet.');
    expect(gapText({ ...now, used: ['/api/orders'], features: [] })).toBe('');
    expect(gapText({ ...now, used: [], features: Array.from({ length: 10 }, (_, i) => `f${i}`) })).toMatch(/f7 and 2 more\.$/);
  });

  it('the longest beginning decides, and every plan names its part', () => {
    expect(planOf(now.parity, '/api/admin/tables/:n/qr.svg')).toMatch(/internet/);
    expect(planOf(now.parity, '/api/admin/tables')).toBe('OFFA16');
    Object.values(now.parity.later).forEach((part) => expect(part).toMatch(/^OFFA\d+[a-z]?$/));
    Object.values(now.parity.never).forEach((why) => expect(why.length).toBeGreaterThan(5));
  });
});
