// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import BillReceipt from './BillReceipt';

// BILL1a3: a paid bill of a loyalty guest prints the points it earned and the guest's balance after it; no line otherwise.

const STORE = { restaurantName: 'Anand Thali House', address: 'Station Road, Anand', footer: 'Visit again' };

const BILL = {
  id: 11, invoiceNumber: 'INV/26-27/000011', taxMode: 'None', taxNote: null, issuedAt: '2026-12-12T06:30:00Z', status: 'Paid',
  orderLabel: 'Takeaway', tokenNumber: 22, customerName: 'Asha', cashierName: 'Meena Patel', waiterName: null,
  itemsTotal: 398, discount: 0, taxableValue: 398, roundOff: 0, total: 398, amountDue: 0, printCount: 0, store: STORE,
  lines: [{ itemName: 'Gujarati Thali', options: null, quantity: 2, unitPrice: 199, amount: 398 }],
  taxSummary: [],
  payments: [{ id: 1, method: 'Cash', amount: 398, tendered: 400, change: 2 }],
  pointsEarned: 3, pointsBalance: 53,
};

afterEach(cleanup);

describe('BILL1a3 loyalty points on the printed bill', () => {
  it('prints the points earned and the balance after the bill', () => {
    render(<BillReceipt bill={BILL} />);
    expect(screen.getByTestId('bill-points')).toHaveTextContent('Points earned: 3, balance: 53');
  });

  it('prints zero points earned with the balance (bill paid with points)', () => {
    render(<BillReceipt bill={{ ...BILL, pointsEarned: 0, pointsBalance: 0 }} />);
    expect(screen.getByTestId('bill-points')).toHaveTextContent('Points earned: 0, balance: 0');
  });

  it('prints no points line without a loyalty guest or on an old bill (negative)', () => {
    const { unmount } = render(<BillReceipt bill={{ ...BILL, pointsEarned: null, pointsBalance: null }} />);
    expect(screen.queryByTestId('bill-points')).not.toBeInTheDocument();
    expect(screen.queryByText(/Points earned/)).not.toBeInTheDocument();
    unmount();
    const { pointsEarned, pointsBalance, ...old } = BILL;
    render(<BillReceipt bill={old} />);
    expect(screen.queryByTestId('bill-points')).not.toBeInTheDocument();
    expect(pointsEarned + pointsBalance).toBe(56);
  });

  it('prints the points line in Gujarati and Hindi', () => {
    const { unmount } = render(<BillReceipt bill={BILL} lang="gu" />);
    expect(screen.getByText('મળેલા પોઇન્ટ: 3, બેલેન્સ: 53')).toBeInTheDocument();
    unmount();
    render(<BillReceipt bill={BILL} lang="hi" />);
    expect(screen.getByText('मिले पॉइंट: 3, बैलेंस: 53')).toBeInTheDocument();
  });
});
