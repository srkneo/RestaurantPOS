import { describe, it, expect, vi, afterEach } from 'vitest';
import { billMessage, idleMessage, openDisplayChannel, paidMessage, payMessage, quantityText, upiQrUrl } from './customerDisplay';
import { installFakeChannel } from '../test/fakeChannel';

// P6-03b (Mahesh, 15 Dec 2026): what the counter sends to the customer screen.
afterEach(() => vi.unstubAllGlobals());

const SALT = { productId: 2, name: 'Salt 1 kg', localName: 'મીઠું', unit: 'pack', quantity: 2, price: 25, mrp: 28 };
const SUGAR = { productId: 5, name: 'Sugar', localName: null, unit: 'kg', quantity: 1.5, price: 44, mrp: 46 };

describe('customerDisplay', () => {
  it('sends each line with its amount, the total and the saving', () => {
    const message = billMessage([SALT, SUGAR], { total: 116, saving: 9, discount: 0 }, 'Shree Kirana');
    expect(message).toEqual({
      type: 'bill', shop: 'Shree Kirana', count: 2, total: 116, saving: 9, discount: 0,
      lines: [
        { id: 2, name: 'Salt 1 kg', localName: 'મીઠું', unit: 'pack', quantity: 2, amount: 50 },
        { id: 5, name: 'Sugar', localName: null, unit: 'kg', quantity: 1.5, amount: 66 },
      ],
    });
  });

  it('shows a UPI amount only when the shop has a UPI ID and some is paid by UPI', () => {
    expect(payMessage('S', 116, '100', true)).toEqual({ type: 'pay', shop: 'S', total: 116, upi: 100 });
    // Negative: no UPI ID, nothing typed, or not a number.
    expect(payMessage('S', 116, '100', false).upi).toBe(0);
    expect(payMessage('S', 116, '', true).upi).toBe(0);
    expect(payMessage('S', 116, 'abc', true).upi).toBe(0);
    expect(payMessage('S', 116, '-5', true).upi).toBe(0);
  });

  it('says thank you with the bill number, change and saving', () => {
    expect(paidMessage('S', { billNo: 'INV/26-27/5', number: 5, total: 116, change: 4, saving: 9 })).toEqual({ type: 'paid', shop: 'S', billNo: 'INV/26-27/5', total: 116, change: 4, saving: 9 });
    expect(paidMessage('S', { number: 7, total: 10 }).billNo).toBe('7');
    expect(idleMessage(null)).toEqual({ type: 'idle', shop: '' });
  });

  it('builds the QR address and quantity text', () => {
    expect(upiQrUrl(116)).toBe('/api/retail/store/upi-qr.svg?amount=116.00');
    expect(quantityText({ unit: 'kg', quantity: 1.5 })).toBe('1.5 kg');
    expect(quantityText({ unit: 'pack', quantity: 2 })).toBe('2');
  });

  it('passes messages between two windows and gives null without BroadcastChannel (negative)', async () => {
    const fake = installFakeChannel(vi);
    const screen = fake.other();
    const counter = openDisplayChannel();
    counter.send(idleMessage('S'));
    await new Promise((r) => setTimeout(r, 60));
    expect(screen.received).toEqual([{ type: 'idle', shop: 'S' }]);
    counter.close();

    vi.stubGlobal('BroadcastChannel', undefined);
    expect(openDisplayChannel()).toBeNull();
  });
});
