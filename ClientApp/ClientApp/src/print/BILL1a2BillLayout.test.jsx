// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import BillReceipt from './BillReceipt';
import { lineParts, totalQty } from './printText';

// BILL1a2: the printed bill shows the cashier and dine-in waiter, Total qty, one Paid by line per payment, the dish
// options under the dish, long names that keep qty, rate and amount on the first line, and You saved with a discount.

const STORE = { restaurantName: 'Anand Thali House', address: 'Station Road, Anand', footer: 'Visit again' };
const LONG = 'Special Paneer Butter Masala with Extra Gravy and Two Butter Naan Combo';

const BILL = {
  id: 9, invoiceNumber: 'INV/26-27/000009', taxMode: 'None', taxNote: null, issuedAt: '2026-12-12T06:30:00Z', status: 'Unpaid',
  orderLabel: 'Table 4', tokenNumber: 21, customerName: null, cashierName: 'Meena Patel', waiterName: 'Raju',
  itemsTotal: 940, discount: 0, taxableValue: 940, roundOff: 0, total: 940, amountDue: 940, printCount: 0, store: STORE,
  lines: [
    { itemName: 'Pizza (Large) + Extra cheese, Crust: Thin', options: 'Extra cheese, Crust: Thin', quantity: 2, unitPrice: 260, amount: 520 },
    { itemName: 'Masala Chai', options: null, quantity: 3, unitPrice: 20, amount: 60 },
    { itemName: 'Kaju Katli (250 g)', options: null, quantity: 1, unitPrice: 300, amount: 300 },
    { itemName: 'Cola', quantity: 1, unitPrice: 60, amount: 60 },
  ],
  taxSummary: [],
  payments: [],
};

const PAID_SPLIT = {
  ...BILL, status: 'Paid', amountDue: 0,
  payments: [{ id: 1, method: 'Cash', amount: 400, tendered: 500, change: 100 }, { id: 2, method: 'Upi', amount: 540 }],
};

afterEach(cleanup);

describe('BILL1a2 printed bill layout', () => {
  it('prints the cashier and, for dine-in, the waiter who took the order', () => {
    render(<BillReceipt bill={BILL} />);
    expect(screen.getByText('Cashier')).toBeInTheDocument();
    expect(screen.getByText('Meena Patel')).toBeInTheDocument();
    expect(screen.getByText('Waiter')).toBeInTheDocument();
    expect(screen.getByText('Raju')).toBeInTheDocument();
  });

  it('prints no cashier or waiter line when the bill has no names (negative)', () => {
    render(<BillReceipt bill={{ ...BILL, cashierName: null, waiterName: '' }} />);
    expect(screen.queryByText('Cashier')).not.toBeInTheDocument();
    expect(screen.queryByText('Waiter')).not.toBeInTheDocument();
  });

  it('shows Total qty next to the sub total; a dish sold by weight counts as one', () => {
    render(<BillReceipt bill={BILL} />);
    expect(screen.getByTestId('bill-total-qty')).toHaveTextContent('Total qty: 7');
    expect(screen.getByText('Total qty: 7')).toBeInTheDocument();
  });

  it('prints one Paid by line per payment of a split bill', () => {
    render(<BillReceipt bill={PAID_SPLIT} />);
    expect(screen.getByText('Paid by Cash')).toBeInTheDocument();
    expect(screen.getByText('Paid by UPI')).toBeInTheDocument();
    expect(screen.getByText('₹400.00')).toBeInTheDocument();
    expect(screen.getByText('₹540.00')).toBeInTheDocument();
    expect(screen.getByText('500.00')).toBeInTheDocument();
  });

  it('prints no Paid by line on an unpaid bill; Due stays (negative)', () => {
    render(<BillReceipt bill={BILL} />);
    expect(screen.queryByText(/Paid by/)).not.toBeInTheDocument();
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('never prints the word card, also for an old card payment, and keeps small change waived (CARD1)', () => {
    const old = { ...BILL, status: 'Paid', amountDue: 0, payments: [{ id: 3, method: 'Card', amount: 937 }, { id: 4, method: 'Waived', amount: 3 }] };
    render(<BillReceipt bill={old} />);
    expect(screen.getByTestId('bill-receipt')).not.toHaveTextContent(/card/i);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Small change waived')).toBeInTheDocument();
    expect(screen.queryByText(/print\.method/)).not.toBeInTheDocument();
  });

  it('prints sizes and add-ons under the dish in small text; the dish line keeps its total', () => {
    render(<BillReceipt bill={BILL} />);
    const dish = screen.getByText('Pizza (Large)');
    expect(dish.closest('tr')).toHaveTextContent('520.00');
    const extra = screen.getByText('+ Extra cheese');
    expect(extra.closest('tr')).toHaveClass('receipt-option');
    expect(screen.getByText('Crust: Thin').closest('tr')).toHaveClass('receipt-option');
    expect(screen.queryByText('Pizza (Large) + Extra cheese, Crust: Thin')).not.toBeInTheDocument();
  });

  it('prints a dish without options as it is, with no option lines (negative)', () => {
    render(<BillReceipt bill={BILL} />);
    const chaiRow = screen.getByText('Masala Chai').closest('tr');
    expect(chaiRow.nextElementSibling).not.toHaveClass('receipt-option');
    expect(screen.getAllByText(/^\+ /)).toHaveLength(1);
    expect(document.querySelectorAll('tr.receipt-option')).toHaveLength(2);
  });

  it('keeps qty, rate and amount of a long dish name on its first line; only the name wraps', () => {
    const long = { ...BILL, itemsTotal: 450, total: 450, amountDue: 450, lines: [{ itemName: LONG, quantity: 3, unitPrice: 150, amount: 450 }] };
    render(<BillReceipt bill={long} width={58} />);
    const cell = screen.getByText(LONG);
    expect(cell).toHaveClass('receipt-item-name');
    const row = cell.closest('tr');
    expect(within(row).getByText('3')).toBeInTheDocument();
    expect(within(row).getByText('150.00')).toBeInTheDocument();
    expect(within(row).getByText('450.00')).toBeInTheDocument();
  });

  it('prints You saved only when a discount was given', () => {
    const { unmount } = render(<BillReceipt bill={{ ...BILL, discount: 50, total: 890, amountDue: 890 }} />);
    expect(screen.getByTestId('bill-you-saved')).toHaveTextContent('You saved ₹50.00');
    unmount();
    render(<BillReceipt bill={BILL} />);
    expect(screen.queryByText(/You saved/)).not.toBeInTheDocument();
  });

  it('prints the new labels in Gujarati and Hindi', () => {
    const bill = { ...PAID_SPLIT, discount: 50, total: 890 };
    const { unmount } = render(<BillReceipt bill={bill} lang="gu" />);
    expect(screen.getByText('કેશિયર')).toBeInTheDocument();
    expect(screen.getByText('કુલ નંગ: 7')).toBeInTheDocument();
    expect(screen.getByText('તમે ₹50.00 બચાવ્યા')).toBeInTheDocument();
    expect(screen.queryByText(/Paid by/)).not.toBeInTheDocument();
    unmount();
    render(<BillReceipt bill={bill} lang="hi" />);
    expect(screen.getByText('कैशियर')).toBeInTheDocument();
    expect(screen.getByText('कुल मात्रा: 7')).toBeInTheDocument();
    expect(screen.getByText('आपने ₹50.00 बचाए')).toBeInTheDocument();
    expect(screen.getByText('UPI से भुगतान')).toBeInTheDocument();
  });

  it('splits the bill name into the dish and its options and counts pieces', () => {
    expect(lineParts({ itemName: 'Burger + Fries + Extra mayo', options: 'Extra mayo' })).toEqual({ name: 'Burger + Fries', options: ['+ Extra mayo'] });
    expect(lineParts({ itemName: 'Cola' })).toEqual({ name: 'Cola', options: [] });
    expect(lineParts({ itemName: 'Pizza + Toppings: Olive & Corn', options: 'Toppings: Olive & Corn' }).options).toEqual(['Toppings: Olive & Corn']);
    expect(totalQty([{ quantity: 2 }, { quantity: 1 }, { quantity: 0 }])).toBe(3);
    expect(totalQty(undefined)).toBe(0);
  });
});
