// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailReceipt from './RetailReceipt';

// RTL04 (Mahesh, 15 Dec 2026): the printed grocery bill.
afterEach(cleanup);

const BILL = {
  id: 9, number: 12, status: 'paid', holdName: null, mrpTotal: 779, gross: 722, discountName: 'Senior citizen', discount: 36.1, roundOff: 0.1,
  total: 686, saving: 93, cash: 500, upi: 200, change: 14, paidAt: '2026-12-15T06:30:00Z',
  lines: [
    { productId: 1, name: 'Atta 5 kg', localName: null, hsn: '1101', gstRate: 5, unit: 'pack', quantity: 2, mrp: 310, price: 289, total: 578, saving: 42 },
    { productId: 3, name: 'Sugar loose', localName: 'ખાંડ', hsn: '1701', gstRate: 5, unit: 'kg', quantity: 0.75, mrp: 52, price: 52, total: 39, saving: 0 },
  ],
  hsn: [
    { hsn: '1101', gstRate: 5, taxable: 522.95, cgst: 13.08, sgst: 13.07 },
    { hsn: '', gstRate: 18, taxable: 35.29, cgst: 3.18, sgst: 3.17 },
  ],
};
const STORE = { shopName: 'Shree Kirana', outletName: 'Shree Kirana', address: 'Station Road, Anand', phone: '9825012345', gstin: '24ABCDE1234F1Z5', header: null, footer: 'Thank you, visit again' };

const show = (bill = BILL, store = STORE) => render(<I18nProvider initialLang="en"><RetailReceipt bill={bill} store={store} /></I18nProvider>);

describe('grocery bill print', () => {
  it('shows the shop, GSTIN, bill number, MRP and rate per line and the loose quantity in kg', () => {
    show();
    const receipt = screen.getByTestId('retail-receipt');
    expect(within(receipt).getByText('Shree Kirana')).toBeInTheDocument();
    expect(within(receipt).getAllByText('Shree Kirana')).toHaveLength(1);
    expect(within(receipt).getByText('GSTIN 24ABCDE1234F1Z5')).toBeInTheDocument();
    expect(within(receipt).getByText('Phone 9825012345')).toBeInTheDocument();
    expect(within(receipt).getByText('Tax invoice')).toBeInTheDocument();
    expect(within(receipt).getByText(/Bill no\. 12/)).toBeInTheDocument();
    expect(within(receipt).getByText('0.750')).toBeInTheDocument();
    expect(within(receipt).getByText('ખાંડ')).toBeInTheDocument();
    expect(within(receipt).getByText('310.00')).toBeInTheDocument();
    expect(within(receipt).getByText('Thank you, visit again')).toBeInTheDocument();
  });

  it('shows the discount, round off, cash, UPI, change and what the customer saved', () => {
    show();
    expect(screen.getByText('Discount Senior citizen')).toBeInTheDocument();
    expect(screen.getByText('-₹36.10')).toBeInTheDocument();
    expect(screen.getByText('₹686.00')).toBeInTheDocument();
    expect(screen.getByText('₹14.00')).toBeInTheDocument();
    expect(screen.getByTestId('retail-saved')).toHaveTextContent('You saved ₹93.00 on MRP ₹779.00');
  });

  it('sums GST per HSN code and shows a dash for a product without HSN', () => {
    show();
    const table = screen.getByRole('table', { name: 'GST by HSN code' });
    expect(within(table).getByText('1101')).toBeInTheDocument();
    expect(within(table).getByText('13.08')).toBeInTheDocument();
    expect(within(table).getByText('13.07')).toBeInTheDocument();
    expect(within(table).getByText('-')).toBeInTheDocument();
    expect(within(table).getByText('18%')).toBeInTheDocument();
  });

  it('leaves out saving, discount, change and the shop lines that are empty (negative)', () => {
    show({ ...BILL, saving: 0, discount: 0, discountName: null, change: 0, upi: 0, hsn: [] }, { shopName: 'Shree Kirana' });
    expect(screen.queryByTestId('retail-saved')).not.toBeInTheDocument();
    expect(screen.queryByText(/Discount/)).not.toBeInTheDocument();
    expect(screen.queryByText(/GSTIN/)).not.toBeInTheDocument();
    expect(screen.queryByText('Change')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'GST by HSN code' })).not.toBeInTheDocument();
  });
});
