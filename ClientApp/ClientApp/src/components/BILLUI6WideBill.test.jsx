// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';

// BILLUI6 (24 Dec 2026): the bill on the left, the payment on the right. A phone shows five lines of a long bill first.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bill = (count, more = {}) => ({
  id: 121, orderId: 3, invoiceNumber: 'INV/26-27/000121', status: 'Unpaid', itemsTotal: count * 100, discount: 0,
  cgst: 0, sgst: 0, roundOff: 0, total: count * 100, amountPaid: 0, amountDue: count * 100, version: 1, payments: [],
  lines: Array.from({ length: count }, (_, i) => ({ itemName: `Dish ${i + 1}`, quantity: 1, unitPrice: 100, amount: 100, chargeKind: null })),
  ...more,
});

async function open(data) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (url === '/api/auth/me') return reply(200, { email: 'x@test.local', roles: ['cashier'] });
    if (url === '/api/print-settings') return reply(200, { paperWidth: 80, printLanguage: 'en' });
    if (url === '/api/orders/3/bill') return reply(200, data);
    return reply(404, {});
  }));
  render(
    <I18nProvider><AuthProvider><ToastProvider><BillDialog orderId={3} onClose={() => {}} /></ToastProvider></AuthProvider></I18nProvider>,
  );
  await screen.findByTestId('bill-items-list', {}, { timeout: 5000 });
  return { left: document.querySelector('.pos-bill-left'), right: document.querySelector('.pos-bill-right') };
}

describe('BILLUI6 bill left, payment right', () => {
  it('the items, the total and the extra actions are left; the payment is right', async () => {
    const { left, right } = await open(bill(2));
    for (const id of ['bill-items-list', 'bill-total-line', 'bill-extras']) expect(left).toContainElement(screen.getByTestId(id));
    expect(right).toContainElement(screen.getByTestId('bill-pay'));
    expect(left).not.toContainElement(screen.getByTestId('bill-pay'));
  });

  it('what is already paid stands above the payment', async () => {
    const { right } = await open(bill(3, { amountPaid: 200, amountDue: 100, payments: [{ id: 1, method: 'Cash', amount: 200 }] }));
    const paid = screen.getByText(/Cash ₹200\.00/);
    expect(right).toContainElement(paid);
    expect(paid.compareDocumentPosition(screen.getByTestId('bill-pay')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a long bill is marked short until Show all is tapped; every line is in the page', async () => {
    await open(bill(12));
    const list = screen.getByTestId('bill-items-list');
    expect(list.querySelectorAll('li')).toHaveLength(12);
    expect(list).toHaveClass('is-short');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12 items' }));
    expect(list).not.toHaveClass('is-short');
    expect(screen.queryByTestId('bill-all-items')).toBeNull();
  });

  it('negative: six items or fewer have no Show all button', async () => {
    await open(bill(6));
    expect(screen.queryByTestId('bill-all-items')).toBeNull();
    expect(screen.getByTestId('bill-items-list')).not.toHaveClass('is-short');
  });

  it('a paid bill has no payment box and says it is paid', async () => {
    const { right } = await open(bill(2, { status: 'Paid', amountPaid: 200, amountDue: 0, payments: [{ id: 1, method: 'Upi', amount: 200 }] }));
    expect(screen.queryByTestId('bill-pay')).toBeNull();
    expect(right.querySelector('.pos-bill-paid')).not.toBeNull();
  });
});
