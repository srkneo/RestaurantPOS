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

describe('BILLUI4 bill window item lines', () => {
  it('shows item lines with extras and skips charge lines', async () => {
    showBill({
      id: 105, orderId: 3, invoiceNumber: 'INV/26-27/000105', status: 'Unpaid',
      itemsTotal: 430, buyOneGetOneValue: 200, discount: 0, packingCharge: 20, deliveryCharge: 0,
      pricesIncludeTax: false, cgst: 6.25, sgst: 6.25, roundOff: 0.5, total: 263,
      amountPaid: 0, amountDue: 263, version: 1, payments: [],
      lines: [
        { itemName: 'Margherita Pizza', quantity: 1, unitPrice: 200, amount: 200, options: null, chargeKind: null, complimentary: false },
        { itemName: 'Margherita Pizza + Extra cheese', quantity: 1, unitPrice: 230, amount: 230, options: 'Extra cheese', chargeKind: null, complimentary: false },
        { itemName: 'Packing charge', quantity: 1, unitPrice: 20, amount: 20, options: null, chargeKind: 'packing', complimentary: false },
      ],
    });
    const list = await screen.findByTestId('bill-items-list', {}, { timeout: 5000 });
    const rows = [...list.querySelectorAll('li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual([
      'Margherita Pizza × 1₹200.00',
      'Margherita Pizza + Extra cheese × 1₹230.00',
    ]);
    expect(screen.getByTestId('bill-items-total-line')).toHaveTextContent('Items total₹430.00');
    expect(screen.getByTestId('bill-total-line')).toHaveTextContent('Bill total₹263.00');
  });

  it('marks complimentary items as Free', async () => {
    showBill({
      id: 107, orderId: 3, invoiceNumber: 'INV/26-27/000107', status: 'Paid',
      itemsTotal: 0, buyOneGetOneValue: 0, discount: 0, packingCharge: 0, deliveryCharge: 0,
      pricesIncludeTax: true, cgst: 0, sgst: 0, roundOff: 0, total: 0,
      amountPaid: 0, amountDue: 0, version: 1, payments: [],
      lines: [
        { itemName: 'Tea', quantity: 1, unitPrice: 0, amount: 0, options: null, chargeKind: null, complimentary: true },
      ],
    });
    const list = await screen.findByTestId('bill-items-list', {}, { timeout: 5000 });
    expect(list).toHaveTextContent('Tea × 1Free₹0.00');
  });

  it('hides the item list when there are only charge lines or no lines', async () => {
    showBill({
      id: 108, orderId: 3, invoiceNumber: 'INV/26-27/000108', status: 'Unpaid',
      itemsTotal: 0, buyOneGetOneValue: 0, discount: 0, packingCharge: 20, deliveryCharge: 0,
      pricesIncludeTax: true, cgst: 0, sgst: 0, roundOff: 0, total: 20,
      amountPaid: 0, amountDue: 20, version: 1, payments: [],
      lines: [
        { itemName: 'Packing charge', quantity: 1, unitPrice: 20, amount: 20, options: null, chargeKind: 'packing', complimentary: false },
      ],
    });
    await screen.findByTestId('bill-total-line', {}, { timeout: 5000 });
    expect(screen.queryByTestId('bill-items-list')).not.toBeInTheDocument();
  });

  it('has bill.freeItem in en, gu and hi', () => {
    expect(en['bill.freeItem']).toBeTruthy();
    expect(gu['bill.freeItem']).toBeTruthy();
    expect(hi['bill.freeItem']).toBeTruthy();
  });
});
