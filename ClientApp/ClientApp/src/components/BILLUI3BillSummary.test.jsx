// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function showBill(bill) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (url === '/api/auth/me') return reply(200, { email: 'x@test.local', roles: ['cashier'] });
    if (url === '/api/print-settings') return reply(200, { paperWidth: 80, printLanguage: 'en' });
    if (url === '/api/orders/3/bill') return reply(200, bill);
    return reply(404, {});
  }));
  return render(
    <I18nProvider>
      <AuthProvider>
        <ToastProvider>
          <BillDialog orderId={3} onClose={() => {}} />
        </ToastProvider>
      </AuthProvider>
    </I18nProvider>,
  );
}

describe('BILLUI3 bill summary order', () => {
  it('shows Items total before Buy 1 Get 1, packing charge, GST, and Bill total', async () => {
    showBill({
      id: 103, orderId: 3, invoiceNumber: 'INV/26-27/000103', status: 'Unpaid',
      itemsTotal: 800, buyOneGetOneValue: 400, discount: 0, packingCharge: 20, deliveryCharge: 0,
      pricesIncludeTax: false, cgst: 10.5, sgst: 10.5, roundOff: 0, total: 441,
      amountPaid: 0, amountDue: 441, version: 1, payments: [], lines: [],
    });
    const itemsLine = await screen.findByTestId('bill-items-total-line', {}, { timeout: 5000 });
    expect(itemsLine).toHaveTextContent('Items total₹800.00');
    const summary = document.querySelector('.pos-bill-summary');
    const labels = [...summary.children].map((row) => row.textContent);
    expect(labels).toEqual([
      'Items total₹800.00',
      'Buy 1 Get 1-₹400.00',
      'Packing charge₹20.00',
      'GST₹21.00',
      'Bill total₹441.00',
      'Paid₹0.00',
      'Due₹441.00',
    ]);
  });

  it('shows discount with minus sign and round off when present', async () => {
    showBill({
      id: 104, orderId: 3, invoiceNumber: 'INV/26-27/000104', status: 'Unpaid',
      itemsTotal: 500, buyOneGetOneValue: 0, discount: 50, packingCharge: 0, deliveryCharge: 0,
      pricesIncludeTax: false, cgst: 11.25, sgst: 11.25, roundOff: -0.5, total: 472,
      amountPaid: 0, amountDue: 472, version: 1, payments: [], lines: [],
    });
    expect(await screen.findByTestId('bill-discount-line', {}, { timeout: 5000 })).toHaveTextContent('-₹50.00');
    expect(screen.getByTestId('bill-gst-line')).toHaveTextContent('GST₹22.50');
    expect(screen.getByTestId('bill-roundoff-line')).toHaveTextContent('Round off-₹0.50');
    expect(screen.getByTestId('bill-total-line')).toHaveTextContent('Bill total₹472.00');
  });

  it('hides the extra GST row when prices already include tax', async () => {
    showBill({
      id: 105, orderId: 3, invoiceNumber: 'INV/26-27/000105', status: 'Unpaid',
      itemsTotal: 400, buyOneGetOneValue: 200, discount: 0, packingCharge: 0, deliveryCharge: 0,
      pricesIncludeTax: true, cgst: 4.76, sgst: 4.76, roundOff: 0, total: 200,
      amountPaid: 0, amountDue: 200, version: 1, payments: [], lines: [],
    });
    expect(await screen.findByTestId('bill-items-total-line', {}, { timeout: 5000 })).toHaveTextContent('₹400.00');
    expect(screen.queryByTestId('bill-gst-line')).not.toBeInTheDocument();
  });

  it('keeps simple bills compact without an Items total row', async () => {
    showBill({
      id: 106, orderId: 3, invoiceNumber: 'INV/26-27/000106', status: 'Unpaid',
      itemsTotal: 100, buyOneGetOneValue: 0, discount: 0, packingCharge: 0, deliveryCharge: 0,
      pricesIncludeTax: true, cgst: 0, sgst: 0, roundOff: 0, total: 100,
      amountPaid: 0, amountDue: 100, version: 1, payments: [], lines: [],
    });
    expect(await screen.findByTestId('bill-total-line', {}, { timeout: 5000 })).toHaveTextContent('Bill total₹100.00');
    expect(screen.queryByTestId('bill-items-total-line')).not.toBeInTheDocument();
  });

  it('has the new labels in en, gu and hi', () => {
    for (const k of ['bill.itemsTotal', 'bill.gst']) {
      expect(en[k], k).toBeTruthy();
      expect(gu[k], k).toBeTruthy();
      expect(hi[k], k).toBeTruthy();
    }
  });
});
