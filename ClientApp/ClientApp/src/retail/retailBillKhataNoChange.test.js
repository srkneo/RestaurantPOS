import { describe, it, expect } from 'vitest';
import { paymentCheck } from './retailBill';

// FIX04 (Mahesh, 15 Dec 2026): when part of a bill is on khata there is no change. Cash can't be more than the part
// not on khata (and not paid by UPI).
describe('khata bills give no change (FIX04)', () => {
  it('takes cash up to the part not on khata', () => {
    expect(paymentCheck(476, '276', '', '200', 2000)).toEqual({ cash: 276, upi: 0, khata: 200, change: 0 });
    expect(paymentCheck(476, '176', '100', '200', 2000)).toEqual({ cash: 176, upi: 100, khata: 200, change: 0 });
    expect(paymentCheck(476, '0', '', '476', 2000)).toEqual({ cash: 0, upi: 0, khata: 476, change: 0 });
  });

  it('refuses extra cash while part of the bill is on khata (negative)', () => {
    expect(paymentCheck(476, '300', '', '200', 2000)).toEqual({ problem: 'retail.billing.khataNoChange', short: 276 });
    expect(paymentCheck(476, '177', '100', '200', 2000)).toEqual({ problem: 'retail.billing.khataNoChange', short: 176 });
    expect(paymentCheck(476, '0.01', '', '476', 2000)).toEqual({ problem: 'retail.billing.khataNoChange', short: 0 });
  });

  it('still gives change on a bill with no khata part', () => {
    expect(paymentCheck(476, '500', '')).toEqual({ cash: 500, upi: 0, change: 24 });
    expect(paymentCheck(476, '500', '', '', 2000)).toEqual({ cash: 500, upi: 0, change: 24 });
  });
});
