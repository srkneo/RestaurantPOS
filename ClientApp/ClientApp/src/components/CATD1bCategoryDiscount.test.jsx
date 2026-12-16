// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';
import BillReceipt from '../print/BillReceipt';
import { billCategories, discountLabel } from './categoryDiscount';

// CATD1b (Mahesh, 13 Dec 2026): discount on one category in the bill window and on the printed bill.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MENU = [
  { id: 1, name: 'Paneer Tikka', category: 'Mains', categoryId: 10 },
  { id: 2, name: 'Cola', category: 'Drinks', categoryId: 12 },
  { id: 3, name: 'Gulab Jamun', category: 'Desserts', categoryId: 13 },
];
const ITEMS = [{ id: 101, menuItemId: 1, quantity: 2 }, { id: 102, menuItemId: 2, quantity: 1 }, { id: 103, menuItemId: 0, quantity: 1, isOpenItem: true }];
const BILL = {
  id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', itemsTotal: 500, total: 494, discount: 6,
  discountCategoryName: 'Drinks', discountCategoryPercent: 10, discountReason: 'Happy hour',
  amountPaid: 0, amountDue: 494, version: 1, payments: [], lines: [],
};

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ key: `${options?.method ?? 'GET'} ${url}`, body: options?.body ? JSON.parse(options.body) : undefined });
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (url === '/api/auth/me') return reply(200, { email: 'x@test.local', roles: ['cashier'] });
    if (url === '/api/print-settings') return reply(200, { paperWidth: 80, printLanguage: 'en' });
    if (url === '/api/orders/3/bill' && options?.method === 'POST') return reply(201, BILL);
    if (url === '/api/orders/3/bill') return reply(404, {});
    if (url === '/api/orders/3') return reply(200, { id: 3, orderType: 'DineIn', items: ITEMS });
    if (url === '/api/menuitems') return reply(200, MENU);
    return reply(404, {});
  }));
  return calls;
}

const renderDialog = () => render(
  <I18nProvider initialLang="en">
    <AuthProvider>
      <ToastProvider>
        <BillDialog orderId={3} onClose={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>,
);

const t = (key, v) => ({ 'catDisc.line': `Discount (${v?.name})`, 'catDisc.linePercent': `Discount (${v?.name} ${v?.percent}%)` }[key] ?? key);

describe('category discount helpers', () => {
  it('lists only the categories of the dishes on the order, by name', () => {
    expect(billCategories(ITEMS, MENU)).toEqual([{ id: 12, name: 'Drinks' }, { id: 10, name: 'Mains' }]);
  });

  it('lists nothing for open items, unknown dishes or no menu (negative)', () => {
    expect(billCategories([{ menuItemId: 0 }, { menuItemId: 99 }], MENU)).toEqual([]);
    expect(billCategories(ITEMS, null)).toEqual([]);
    expect(billCategories(null, MENU)).toEqual([]);
  });

  it('names the category and percent on the discount line', () => {
    expect(discountLabel(BILL, t, 'print.discount')).toBe('Discount (Drinks 10%)');
    expect(discountLabel({ ...BILL, discountCategoryPercent: null }, t, 'print.discount')).toBe('Discount (Drinks)');
    expect(discountLabel({ discount: 50 }, t, 'print.discount')).toBe('print.discount');
  });
});

describe('Bill window category discount', () => {
  it('offers the order categories, needs a reason, and sends the category', async () => {
    const calls = mockApi();
    renderDialog();
    fireEvent.click(await screen.findByLabelText('Percent off'));
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '10' } });
    const on = screen.getByLabelText('Discount on');
    expect(Array.from(on.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Whole bill', 'Drinks', 'Mains']);
    fireEvent.change(on, { target: { value: '12' } });

    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    expect(await screen.findByText('Write a reason of 3 to 100 characters for a category discount.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/orders/3/bill')).toBe(false);

    fireEvent.change(screen.getByLabelText('Reason (needed for a category discount)'), { target: { value: 'Happy hour' } });
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/orders/3/bill')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /api/orders/3/bill').body).toMatchObject({ discountPercent: 10, discountCategoryId: 12, discountReason: 'Happy hour' });
    expect(await screen.findByTestId('bill-discount-line')).toHaveTextContent('Discount (Drinks 10%)');
  });

  it('a whole-bill discount sends no category and needs no reason (negative)', async () => {
    const calls = mockApi();
    renderDialog();
    fireEvent.click(await screen.findByLabelText('Percent off'));
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '10' } });
    expect(screen.queryByLabelText('Reason (needed for a category discount)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/orders/3/bill')).toBe(true));
    const body = calls.find((c) => c.key === 'POST /api/orders/3/bill').body;
    expect(body.discountCategoryId).toBeUndefined();
    expect(body.discountReason).toBeUndefined();
  });
});

describe('Printed bill', () => {
  it('shows the category discount line', () => {
    render(<BillReceipt bill={{
      ...BILL, taxMode: 'None', issuedAt: '2026-12-13T06:30:00Z', orderLabel: 'Table 4', tokenNumber: 7, taxableValue: 494, cgst: 0, sgst: 0,
      roundOff: 0, printCount: 0, store: { restaurantName: 'Anand Thali House' }, lines: [{ itemName: 'Cola', quantity: 1, unitPrice: 60, amount: 60 }], taxSummary: [],
    }} />);
    expect(screen.getByTestId('receipt-discount')).toHaveTextContent('Discount (Drinks 10%)');
  });
});
