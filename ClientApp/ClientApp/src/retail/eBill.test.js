import { describe, it, expect } from 'vitest';
import { billLink, billText, mobileOf, smsLink, whatsappLink } from './eBill';

// P6-03b (Mahesh, 15 Dec 2026): the e-bill text and links.
const words = {
  'retail.ebill.billLine': 'Bill {number} · {time}',
  'retail.ebill.itemLine': '{name} × {quantity} = {amount}',
  'retail.ebill.more': 'and {count} more items',
  'retail.ebill.discount': 'Discount {amount}',
  'retail.ebill.total': 'Total {amount} ({count} items)',
  'retail.ebill.saved': 'You saved {amount} on MRP',
  'retail.ebill.paid': 'Paid: {parts}',
  'retail.ebill.cash': 'Cash {amount}',
  'retail.ebill.link': 'See your bill: {link}',
  'retail.ebill.upi': 'UPI {amount}',
  'retail.ebill.khata': 'Khata {amount}',
  'retail.ebill.thanks': 'Thank you for shopping with us.',
  'retail.receipt.gstin': 'GSTIN {gstin}',
};
const t = (key, values = {}) => (words[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(values[k]));

const BILL = {
  billNo: 'INV/26-27/5', number: 5, paidAt: null, total: 116, discount: 0, saving: 9, cash: 120, change: 4, upi: 0, khata: 0,
  lines: [{ name: 'Salt 1 kg', quantity: 2, total: 50 }, { name: 'Sugar', quantity: 1.5, total: 66 }],
};

describe('eBill', () => {
  it('reads Indian mobile numbers in the usual forms', () => {
    expect(mobileOf('9825011111')).toBe('9825011111');
    expect(mobileOf('+91 98250 11111')).toBe('9825011111');
    expect(mobileOf('098250-11111')).toBe('9825011111');
    // Negative: too short, a landline-like start, letters only, empty.
    expect(mobileOf('982501111')).toBeNull();
    expect(mobileOf('2692123456')).toBeNull();
    expect(mobileOf('abc')).toBeNull();
    expect(mobileOf('')).toBeNull();
  });

  it('writes the bill as a short message', () => {
    const text = billText(BILL, { shopName: 'Shree Kirana', gstin: '24ABCDE1234F1Z5', footer: null }, t);
    expect(text).toBe([
      'Shree Kirana', 'Bill INV/26-27/5 ·', '',
      'Salt 1 kg × 2 = ₹50.00', 'Sugar × 1.5 = ₹66.00', '',
      'Total ₹116.00 (2 items)', 'You saved ₹9.00 on MRP', 'Paid: Cash ₹116.00', 'GSTIN 24ABCDE1234F1Z5', '',
      'Thank you for shopping with us.',
    ].join('\n'));
  });

  it('EBILL1: with a link the message is short and the items are behind the link', () => {
    const text = billText(BILL, { shopName: 'Shree Kirana', gstin: '24ABCDE1234F1Z5' }, t, 'https://vyompos.in/bill/shop/abc');
    expect(text).toBe([
      'Shree Kirana', 'Bill INV/26-27/5 ·', 'Total ₹116.00 (2 items)', 'You saved ₹9.00 on MRP', 'Paid: Cash ₹116.00', '',
      'See your bill: https://vyompos.in/bill/shop/abc', '', 'Thank you for shopping with us.',
    ].join('\n'));
  });

  it('EBILL1: gives a link only when a phone outside the shop can open it', () => {
    const at = (address) => billLink('abc', new URL(address));
    expect(at('https://vyompos.in/retail/billing')).toBe('https://vyompos.in/bill/shop/abc');
    expect(at('https://pos.shop.co.in')).toBe('https://pos.shop.co.in/bill/shop/abc');
    // Negative: this PC, the shop's own network, no safe address, no token yet.
    for (const inside of ['http://localhost:8080', 'https://localhost', 'http://192.168.1.20', 'https://10.0.0.5', 'https://172.20.1.1', 'https://shop-pc', 'https://shop-pc.local', 'http://vyompos.in']) expect(at(inside)).toBeNull();
    expect(billLink(null, new URL('https://vyompos.in'))).toBeNull();
  });

  it('cuts a long bill to 40 items and uses the shop footer', () => {
    const lines = Array.from({ length: 45 }, (_, n) => ({ name: `Item ${n + 1}`, quantity: 1, total: 10 }));
    const text = billText({ ...BILL, lines, discount: 5, saving: 0, cash: 0, change: 0, upi: 300, khata: 145 }, { shopName: 'S', footer: 'Visit again' }, t);
    expect(text).toContain('Item 40 × 1');
    expect(text).not.toContain('Item 41 ×');
    expect(text).toContain('and 5 more items');
    expect(text).toContain('Discount ₹5.00');
    expect(text).toContain('Paid: UPI ₹300.00, Khata ₹145.00');
    expect(text.endsWith('Visit again')).toBe(true);
  });

  it('builds WhatsApp and SMS links with the message', () => {
    expect(whatsappLink('9825011111', 'Hi & bye')).toBe('https://wa.me/919825011111?text=Hi%20%26%20bye');
    expect(smsLink('9825011111', 'Hi')).toBe('sms:+919825011111?body=Hi');
  });
});
