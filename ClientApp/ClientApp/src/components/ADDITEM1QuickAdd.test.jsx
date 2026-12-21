// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import QuickAddItemsPanel, { filterQuickItems } from './QuickAddItemsPanel';
import BillDialog from './BillDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MENU = [
  { id: 1, name: 'Chaas', shortCode: 'CH', price: 50, isAvailable: true, isVeg: true },
  { id: 2, name: 'Samosa', shortCode: 'SM', price: 40, isAvailable: true, isVeg: true },
  { id: 3, name: 'Pizza', price: 200, isAvailable: true, variants: [{ id: 31, name: 'Regular', price: 200 }, { id: 32, name: 'Large', price: 320 }] },
  { id: 4, name: 'Paneer Loose', price: 400, isAvailable: true, soldByWeight: true },
  { id: 5, name: 'Sold Out Dish', price: 99, isAvailable: false },
];

const renderPanel = (props) => render(<I18nProvider><QuickAddItemsPanel orderId={12} {...props} /></I18nProvider>);

function mockBillApi({ bill = null, status = 'Unpaid', payments = [] } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
    if (url === '/api/print-settings') return { ok: true, json: async () => ({}) };
    if (url === '/api/orders/12/bill') {
      if (!bill) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, json: async () => ({ id: 7, orderId: 12, invoiceNumber: 'INV/26-27/000007', status, itemsTotal: 100, total: 100, amountPaid: 0, amountDue: status === 'Paid' ? 0 : 100, payments, lines: [], taxSummary: [] }) };
    }
    if (url === '/api/orders/12' && (!opts || !opts.method)) return { ok: true, json: async () => ({ id: 12, tokenNumber: 5, orderType: 'Takeaway', version: 3, status: 'Received', items: [] }) };
    if (url === '/api/menuitems') return { ok: true, json: async () => MENU };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderBill = () => render(
  <I18nProvider>
    <AuthProvider initialUser={{ userName: 'Mahesh', roles: ['admin'] }}>
      <ToastProvider>
        <BillDialog orderId={12} onClose={() => {}} onChanged={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>,
);

describe('ADDITEM1 quick add items', () => {
  it('filters by name or exact short code and omits unavailable items', () => {
    expect(filterQuickItems(MENU, '').map((i) => i.name)).not.toContain('Sold Out Dish');
    expect(filterQuickItems(MENU, 'sm').map((i) => i.name)[0]).toBe('Samosa');
    expect(filterQuickItems(MENU, 'cha').map((i) => i.name)).toEqual(['Chaas']);
  });

  it('adds simple and variant dishes and posts to add-items with the fresh order version', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      calls.push({ url, opts });
      if (url === '/api/orders/12' && !opts) return { ok: true, json: async () => ({ id: 12, tokenNumber: 5, version: 4, status: 'Received' }) };
      if (url === '/api/menuitems') return { ok: true, json: async () => MENU };
      if (url === '/api/orders/12/add-items' && opts?.method === 'POST') return { ok: true, json: async () => ({ id: 12, version: 5 }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    const onDone = vi.fn();
    renderPanel({ onDone, onCancel: () => {} });

    const search = await screen.findByLabelText('Search dish or short code');
    expect(screen.getByRole('button', { name: 'Add to order' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Paneer Loose/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Chaas/ }));
    fireEvent.click(screen.getByRole('button', { name: /Large/ }));
    fireEvent.click(screen.getByRole('button', { name: 'One more Chaas' }));
    expect(search).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add 3 to order' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onDone.mock.calls[0][1]).toBe(3);

    const post = calls.find((c) => c.url === '/api/orders/12/add-items');
    expect(JSON.parse(post.opts.body)).toEqual({
      version: 4,
      items: [
        { menuItemId: 1, quantity: 2 },
        { menuItemId: 3, quantity: 1, variantId: 32 },
      ],
    });
  });

  it('shows the server refusal message and keeps the panel open (negative)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      if (url === '/api/orders/12' && !opts) return { ok: true, json: async () => ({ id: 12, tokenNumber: 5, version: 4, status: 'Received' }) };
      if (url === '/api/menuitems') return { ok: true, json: async () => MENU };
      if (url === '/api/orders/12/add-items') return { ok: false, status: 409, json: async () => ({ message: 'This order was changed on another screen.' }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    const onDone = vi.fn();
    renderPanel({ onDone, onCancel: () => {} });

    fireEvent.click(await screen.findByRole('button', { name: /Chaas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 to order' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This order was changed on another screen.');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows Add items before Make bill and on unpaid bills with 0 payments, hides once paid or partially paid (negative)', async () => {
    mockBillApi({ bill: null });
    renderBill();
    expect(await screen.findByTestId('bill-add-items')).toBeInTheDocument();
    cleanup();

    mockBillApi({ bill: true, status: 'Unpaid', payments: [] });
    renderBill();
    expect(await screen.findByTestId('bill-add-items')).toBeInTheDocument();
    cleanup();

    mockBillApi({ bill: true, status: 'Unpaid', payments: [{ id: 1, method: 'Cash', amount: 50 }] });
    renderBill();
    await screen.findByText('Bill INV/26-27/000007');
    expect(screen.queryByTestId('bill-add-items')).toBeNull();
    cleanup();

    mockBillApi({ bill: true, status: 'Paid', payments: [{ id: 1, method: 'Cash', amount: 100 }] });
    renderBill();
    await screen.findByText('Bill INV/26-27/000007');
    expect(screen.queryByTestId('bill-add-items')).toBeNull();
  });
});
