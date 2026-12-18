// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import BillReceipt from './BillReceipt';
import { totalQty } from './printText';

// CHG1c (Mahesh, 18 Dec 2026): a takeaway bill printed Packing charge among the dishes and counted it in Total qty, so
// the bill seemed to jump from the Sub total to the Taxable value. The charges now print under the Sub total.
vi.mock('../CapabilityContext', () => ({ useCapabilities: () => ({ has: () => true }) }));

afterEach(cleanup);

const BILL = {
  id: 84, invoiceNumber: 'INV/26-27/000084', status: 'Paid', orderType: 'Takeaway', tokenNumber: 28, taxMode: 'Regular',
  createdAt: '2026-12-18T14:14:00Z', itemsTotal: 150, discount: 0, taxableValue: 170, cgst: 4.25, sgst: 4.25, roundOff: 0.5,
  total: 179, packingCharge: 20, deliveryCharge: 0, payments: [{ id: 1, method: 'Cash', amount: 179 }],
  taxSummary: [{ taxRate: 5, taxableValue: 170, cgst: 4.25, sgst: 4.25 }],
  lines: [
    { itemName: 'Mini Thali', quantity: 1, unitPrice: 150, amount: 150, taxRate: 5 },
    { itemName: 'Packing charge', chargeKind: 'Packing', quantity: 1, unitPrice: 20, amount: 20, taxRate: 5 },
  ],
};

describe('CHG1c charges on the printed bill', () => {
  it('prints the packing charge under the Sub total, not in the item table', () => {
    render(<BillReceipt bill={BILL} />);
    const table = screen.getByRole('table');
    expect(within(table).getByText('Mini Thali')).toBeInTheDocument();
    expect(within(table).queryByText(/Packing/)).toBeNull();
    const charge = screen.getByTestId('bill-charge-row');
    expect(charge).toHaveTextContent('20.00');
    expect(charge).toHaveTextContent(/Packing/);
    // Sub total, then the charge, then the taxable value
    const text = document.body.textContent;
    expect(text.indexOf('150.00', text.indexOf('Sub total'))).toBeLessThan(text.indexOf(charge.textContent));
    expect(text.indexOf(charge.textContent)).toBeLessThan(text.indexOf('Taxable value'));
  });

  it('counts only dishes in Total qty', () => {
    render(<BillReceipt bill={BILL} />);
    expect(screen.getByTestId('bill-total-qty')).toHaveTextContent('Total qty: 1');
    expect(totalQty(BILL.lines)).toBe(1);
  });

  it('prints packing and delivery as two rows on a delivery bill', () => {
    const lines = [...BILL.lines, { itemName: 'Delivery charge', chargeKind: 'Delivery', quantity: 1, unitPrice: 40, amount: 40, taxRate: 5 }];
    render(<BillReceipt bill={{ ...BILL, orderType: 'Delivery', deliveryCharge: 40, lines }} />);
    expect(screen.getAllByTestId('bill-charge-row')).toHaveLength(2);
    expect(screen.getByTestId('bill-total-qty')).toHaveTextContent('Total qty: 1');
  });

  it('negative: a dine-in bill without charges prints no charge row', () => {
    render(<BillReceipt bill={{ ...BILL, orderType: 'DineIn', packingCharge: 0, lines: [BILL.lines[0]] }} />);
    expect(screen.queryByTestId('bill-charge-row')).toBeNull();
  });
});
