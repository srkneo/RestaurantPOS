// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { CapabilityProvider } from '../CapabilityContext';
import BillReceipt from './BillReceipt';

const auth = vi.hoisted(() => ({ value: { user: { email: 'cashier@test.local', roles: ['cashier'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const BILL = {
  id: 7, invoiceNumber: 'INV/26-27/000007', taxMode: 'None', taxNote: null, issuedAt: '2026-12-07T06:30:00Z', status: 'Unpaid',
  orderLabel: 'Takeaway', tokenNumber: 24, customerName: null,
  itemsTotal: 50, discount: 0, taxableValue: 50, cgst: 0, sgst: 0, roundOff: 0, total: 50, amountDue: 50, printCount: 0,
  store: { restaurantName: 'Anand Counter' },
  lines: [{ itemName: 'Vada Pav', quantity: 2, unitPrice: 25, amount: 50 }],
  taxSummary: [],
  payments: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BillReceipt big token follows CapabilityContext tokens capability', () => {
  it('shows big token when tokens capability is present and hides it when absent', async () => {
    let caps = ['tokens'];
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ capabilities: caps }) })));

    const first = render(<CapabilityProvider><BillReceipt bill={BILL} /></CapabilityProvider>);
    const block = await screen.findByTestId('bill-big-token', {}, { timeout: 5000 });
    expect(block.querySelector('.receipt-token-big')).toHaveTextContent('24');
    first.unmount();

    caps = ['stock'];
    render(<CapabilityProvider><BillReceipt bill={BILL} /></CapabilityProvider>);
    await waitFor(() => expect(screen.queryByTestId('bill-big-token')).not.toBeInTheDocument());
  });
});
