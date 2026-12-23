import { describe, it, expect } from 'vitest';
import { mobileOf, orderLineFor, withSuggestions, orderBody, receiveLinesFor, receiveBody, whatsappLink, smsLink, isOpen } from './retailPurchaseOrders';

// P7-01b (Mahesh, 15 Dec 2026): purchase order helpers repeat the server's checks.
const NOW = new Date(2026, 11, 15, 10, 0, 0);
const ATTA = { id: 7, name: 'Atta 5kg', unit: 'pack', mrp: 310, costPrice: 250 };
const SUGAR = { id: 8, name: 'Loose sugar', unit: 'kg', mrp: 60, costPrice: null };
const FORM = { supplier: ' Shree Traders ', supplierPhone: '+91 98765-43210', expectedOn: '2026-12-18', note: ' Fresh stock ' };
const ORDER = {
  id: 3, number: 3, status: 'part',
  lines: [
    { productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: 24, costPrice: 250, received: 10, left: 14, mrp: 310 },
    { productId: 8, name: 'Loose sugar', unit: 'kg', quantity: 25, costPrice: null, received: 25, left: 0, mrp: 60 },
    { productId: 9, name: 'Wagh Bakri Tea', unit: 'pack', quantity: 6, costPrice: null, received: 0, left: 6, mrp: 0 },
  ],
};

describe('purchase order helpers', () => {
  it('reads a 10-digit mobile with +91, 0, spaces or dashes and refuses others (negative)', () => {
    expect(mobileOf('+91 98765 43210')).toBe('9876543210');
    expect(mobileOf('098765-43210')).toBe('9876543210');
    expect(mobileOf('9876543210')).toBe('9876543210');
    expect(mobileOf('5876543210')).toBeNull();
    expect(mobileOf('12345')).toBeNull();
    expect(mobileOf('')).toBeNull();
  });

  it('knows which orders are still open', () => {
    expect(['draft', 'sent', 'part'].every(isOpen)).toBe(true);
    expect(['received', 'closed', 'cancelled'].some(isOpen)).toBe(false);
  });

  it('adds low-stock suggestions once, with their quantity and cost', () => {
    const lines = [orderLineFor(ATTA)];
    const result = withSuggestions(lines, [
      { productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: 16, costPrice: 250 },
      { productId: 8, name: 'Loose sugar', unit: 'kg', quantity: 8.75, costPrice: null },
    ]);
    expect(result.added).toBe(1);
    expect(result.lines).toEqual([
      { productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: '1', costPrice: '250' },
      { productId: 8, name: 'Loose sugar', unit: 'kg', quantity: '8.75', costPrice: '' },
    ]);
  });

  it('builds the order body with trimmed text, the mobile and an empty cost as none', () => {
    const lines = [{ ...orderLineFor(ATTA), quantity: '24' }, { ...orderLineFor(SUGAR), quantity: '25.5' }];
    expect(orderBody(FORM, lines, NOW)).toEqual({ body: {
      supplier: 'Shree Traders', supplierPhone: '9876543210', expectedOn: '2026-12-18', note: 'Fresh stock',
      lines: [{ productId: 7, quantity: 24, costPrice: 250 }, { productId: 8, quantity: 25.5, costPrice: null }],
    } });
    expect(orderBody({ supplier: 'A', supplierPhone: '', expectedOn: '', note: '' }, [orderLineFor(ATTA)], NOW).body)
      .toMatchObject({ supplierPhone: null, expectedOn: null, note: null });
  });

  it('refuses a missing supplier, a bad mobile, a past date, no lines and bad lines (negative)', () => {
    const lines = [orderLineFor(ATTA)];
    expect(orderBody({ ...FORM, supplier: ' ' }, lines, NOW)).toEqual({ error: 'retail.purchases.supplierNeeded' });
    expect(orderBody({ ...FORM, supplierPhone: '12345' }, lines, NOW)).toEqual({ error: 'retail.orders.phoneBad' });
    expect(orderBody({ ...FORM, expectedOn: '2026-12-14' }, lines, NOW)).toEqual({ error: 'retail.orders.pastDate' });
    expect(orderBody({ ...FORM, note: 'x'.repeat(201) }, lines, NOW)).toEqual({ error: 'retail.purchases.noteLong' });
    expect(orderBody(FORM, [], NOW)).toEqual({ error: 'retail.purchases.noLines' });
    expect(orderBody(FORM, [{ ...orderLineFor(ATTA), quantity: '1.5' }], NOW)).toEqual({ error: 'retail.stock.whole', vars: { line: 1 } });
    expect(orderBody(FORM, [orderLineFor(ATTA), { ...orderLineFor(SUGAR), costPrice: '4.555' }], NOW)).toEqual({ error: 'retail.purchases.priceDecimals', vars: { line: 2 } });
  });

  it('fills receive lines with what is still to come, the order cost and the MRP', () => {
    expect(receiveLinesFor(ORDER)).toEqual([
      { productId: 7, name: 'Atta 5kg', unit: 'pack', left: 14, quantity: '14', costPrice: '250', mrp: '310' },
      { productId: 9, name: 'Wagh Bakri Tea', unit: 'pack', left: 6, quantity: '6', costPrice: '', mrp: '' },
    ]);
  });

  it('builds the receive body and skips lines that did not come', () => {
    const lines = receiveLinesFor(ORDER);
    lines[1] = { ...lines[1], quantity: '' };
    expect(receiveBody({ billNo: ' ST-501 ', billDate: '2026-12-15', note: '' }, lines, NOW)).toEqual({ body: {
      billNo: 'ST-501', billDate: '2026-12-15', note: null, lines: [{ productId: 7, quantity: 14, costPrice: 250, mrp: 310 }],
    } });
  });

  it('refuses a receive with no bill number, a future date, nothing that came or a bad line (negative)', () => {
    const lines = receiveLinesFor(ORDER);
    expect(receiveBody({ billNo: '', billDate: '2026-12-15' }, lines, NOW)).toEqual({ error: 'retail.purchases.billNoNeeded' });
    expect(receiveBody({ billNo: 'A', billDate: '2026-12-16' }, lines, NOW)).toEqual({ error: 'retail.purchases.future' });
    expect(receiveBody({ billNo: 'A' }, lines.map((l) => ({ ...l, quantity: '0' })), NOW)).toEqual({ error: 'retail.orders.nothingCame' });
    expect(receiveBody({ billNo: 'A' }, lines, NOW)).toEqual({ error: 'retail.purchases.costNeeded', vars: { line: 2 } });
    expect(receiveBody({ billNo: 'A' }, [{ ...lines[0], costPrice: '320' }], NOW)).toEqual({ error: 'retail.purchases.costAboveMrp', vars: { line: 1 } });
  });

  it('builds WhatsApp and SMS links that open with the text and wait for the owner to press Send', () => {
    expect(whatsappLink('9876543210', 'PO-3\n1. Atta')).toBe('https://wa.me/919876543210?text=PO-3%0A1.%20Atta');
    expect(whatsappLink(null, 'PO-3')).toBe('https://wa.me/?text=PO-3');
    expect(smsLink('9876543210', 'PO-3')).toBe('sms:+919876543210?body=PO-3');
    expect(smsLink(null, 'PO-3')).toBe('sms:?body=PO-3');
  });
});
