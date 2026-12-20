import { describe, it, expect } from 'vitest';
import { paymentCheck, restOnKhata } from './retailBill';

// RTL08e (Mahesh, 15 Dec 2026): part of a grocery bill can go on a customer's khata, within what they can still take.
describe('khata in the payment check', () => {
  it('counts the khata part and leaves cash and UPI bills as before', () => {
    expect(paymentCheck(686, '200', '', '486', 500)).toEqual({ cash: 200, upi: 0, khata: 486, change: 0 });
    expect(paymentCheck(686, '0', '186', '500', 500)).toEqual({ cash: 0, upi: 186, khata: 500, change: 0 });
    expect(paymentCheck(686, '700', '', '', 500)).toEqual({ cash: 700, upi: 0, change: 14 });
    expect(paymentCheck(686, '500', '200')).toEqual({ cash: 500, upi: 200, change: 14 });
  });

  it('refuses khata above the bill after UPI, past the limit, below 0 or with 3 decimals (negative)', () => {
    expect(paymentCheck(686, '', '200', '500', 1000)).toEqual({ problem: 'retail.billing.khataTooMuch' });
    expect(paymentCheck(686, '186', '', '500', 400)).toEqual({ problem: 'retail.billing.khataLimit', short: 400 });
    expect(paymentCheck(686, '', '', '-5', 500)).toEqual({ problem: 'retail.billing.badAmount' });
    expect(paymentCheck(686, '', '', '10.555', 500)).toEqual({ problem: 'retail.billing.badAmount' });
    expect(paymentCheck(686, '100', '', '500', 500)).toEqual({ problem: 'retail.billing.short', short: 86 });
  });

  it('puts the rest of the bill on khata, never past what the customer can take', () => {
    expect(restOnKhata(686, '186', '', 1000)).toBe(500);
    expect(restOnKhata(686, '', '86', 300)).toBe(300);
    expect(restOnKhata(686, '700', '', 300)).toBe(0);
    expect(restOnKhata(686, 'ten', '', 1000)).toBe(686);
  });
});
