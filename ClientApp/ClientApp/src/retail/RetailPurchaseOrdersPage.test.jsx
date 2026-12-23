// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailPurchaseOrdersPage from './RetailPurchaseOrdersPage';

// P7-01b (Mahesh, 15 Dec 2026): purchase orders: make, share, receive and close.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROW = { id: 3, number: 3, supplier: 'Shree Traders', status: 'sent', expectedOn: '2026-12-18', lineCount: 1, total: 6000, createdAt: '2026-12-15T05:00:00Z', sentAt: '2026-12-15T05:10:00Z' };
const ORDER = {
  id: 3, number: 3, supplier: 'Shree Traders', supplierPhone: '9876543210', expectedOn: '2026-12-18', note: null, status: 'sent',
  total: 6000, createdAt: '2026-12-15T05:00:00Z', createdBy: 'owner', sentAt: '2026-12-15T05:10:00Z', closedAt: null,
  lines: [{ productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: 24, costPrice: 250, received: 0, left: 24, mrp: 310 }],
  deliveries: [], text: 'Purchase order PO-3\nTo: Shree Traders\n1. Atta 5kg: 24 pack',
};

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, url, body });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url, body);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailPurchaseOrdersPage /></ToastProvider></I18nProvider>);

describe('RetailPurchaseOrdersPage', () => {
  it('lists open orders and asks again when the filter changes', async () => {
    const calls = mockApi({ 'GET /api/retail/purchase-orders': (url) => [200, url.includes('status=all') ? [] : [ROW]] });
    show();
    expect(await screen.findByText('PO-3', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByTestId('retail-order-3')).toHaveTextContent('Sent');
    expect(calls[0].url).toBe('/api/retail/purchase-orders?status=open');
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'all' } });
    expect(await screen.findByText('No purchase orders here yet.')).toBeInTheDocument();
  });

  it('makes a draft from a scan and the low-stock list', async () => {
    const calls = mockApi({
      'GET /api/retail/purchase-orders': () => [200, []],
      'GET /api/retail/products/code/8901': () => [200, { id: 7, name: 'Atta 5kg', unit: 'pack', mrp: 310, costPrice: 250 }],
      'GET /api/retail/purchase-orders/suggest': () => [200, [{ productId: 8, name: 'Loose sugar', unit: 'kg', onHand: 1.25, reorderLevel: 5, onOrder: 0, quantity: 8.75, costPrice: null }]],
      'POST /api/retail/purchase-orders': (url, body) => [201, { ...ORDER, status: 'draft', supplier: body.supplier }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New order' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'Shree Traders' } });
    fireEvent.change(screen.getByLabelText("Supplier's mobile (for WhatsApp)"), { target: { value: '98765 43210' } });
    fireEvent.change(screen.getByLabelText(/Scan or type/), { target: { value: '8901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByTestId('retail-order-line-7')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add low-stock products' }));
    expect(await screen.findByText('1 low-stock products added.')).toBeInTheDocument();
    expect(screen.getByTestId('retail-order-estimate')).toHaveTextContent('250');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('PO-3 · Shree Traders')).toBeInTheDocument();
    const post = calls.find((c) => c.key === 'POST /api/retail/purchase-orders').body;
    expect(post).toEqual({ supplier: 'Shree Traders', supplierPhone: '9876543210', expectedOn: null, note: null,
      lines: [{ productId: 7, quantity: 1, costPrice: 250 }, { productId: 8, quantity: 8.75, costPrice: null }] });
    expect(calls.find((c) => c.key === 'GET /api/retail/purchase-orders/suggest').url).toBe('/api/retail/purchase-orders/suggest?supplier=Shree%20Traders');
  });

  it('refuses a bad mobile before saving (negative)', async () => {
    const calls = mockApi({ 'GET /api/retail/purchase-orders': () => [200, []] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New order' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'Shree Traders' } });
    fireEvent.change(screen.getByLabelText("Supplier's mobile (for WhatsApp)"), { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Type the supplier's 10-digit mobile number, or leave it empty.");
    expect(calls.some((c) => c.key === 'POST /api/retail/purchase-orders')).toBe(false);
  });

  it('shares a sent order with WhatsApp and SMS links', async () => {
    mockApi({
      'GET /api/retail/purchase-orders': () => [200, [ROW]],
      'GET /api/retail/purchase-orders/3': () => [200, ORDER],
      'POST /api/retail/purchase-orders/3/send': () => [200, ORDER],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open PO-3 from Shree Traders' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Share again' }));
    expect(await screen.findByTestId('retail-order-share')).toBeInTheDocument();
    expect(screen.getByLabelText('Order text')).toHaveValue(ORDER.text);
    expect(screen.getByRole('link', { name: 'Open in WhatsApp' })).toHaveAttribute('href', `https://wa.me/919876543210?text=${encodeURIComponent(ORDER.text)}`);
    expect(screen.getByRole('link', { name: 'Open in SMS' }).getAttribute('href')).toMatch(/^sms:\+919876543210\?body=/);
  });

  it('receives goods against the order as a supplier bill', async () => {
    let detail = ORDER;
    const calls = mockApi({
      'GET /api/retail/purchase-orders': () => [200, [ROW]],
      'GET /api/retail/purchase-orders/3': () => [200, detail],
      'POST /api/retail/purchase-orders/3/receive': () => {
        detail = { ...ORDER, status: 'part', lines: [{ ...ORDER.lines[0], received: 20, left: 4 }], deliveries: [{ id: 41, billNo: 'ST-501', billDate: '2026-12-15T00:00:00Z', total: 5000 }] };
        return [201, { id: 41, supplier: 'Shree Traders', billNo: 'ST-501', total: 5000 }];
      },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open PO-3 from Shree Traders' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Goods received' }));
    fireEvent.change(await screen.findByLabelText('Bill number'), { target: { value: 'ST-501' } });
    fireEvent.change(screen.getByLabelText('Quantity of Atta 5kg that came'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save supplier bill' }));
    expect(await screen.findByTestId('retail-order-delivery-41')).toBeInTheDocument();
    expect(screen.getByTestId('retail-order-status')).toHaveTextContent('Part received');
    const post = calls.find((c) => c.key === 'POST /api/retail/purchase-orders/3/receive').body;
    expect(post.billNo).toBe('ST-501');
    expect(post.lines).toEqual([{ productId: 7, quantity: 20, costPrice: 250, mrp: 310 }]);
  });

  it('shows the server message when a delivery bill was entered before (negative)', async () => {
    mockApi({
      'GET /api/retail/purchase-orders': () => [200, [ROW]],
      'GET /api/retail/purchase-orders/3': () => [200, ORDER],
      'POST /api/retail/purchase-orders/3/receive': () => [409, { message: "This supplier's bill is already entered. Open it from the purchase list." }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open PO-3 from Shree Traders' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Goods received' }));
    fireEvent.change(await screen.findByLabelText('Bill number'), { target: { value: 'ST-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save supplier bill' }));
    expect(await screen.findByText("This supplier's bill is already entered. Open it from the purchase list.")).toBeInTheDocument();
  });

  it('closes an order with nothing received as cancelled', async () => {
    const calls = mockApi({
      'GET /api/retail/purchase-orders': () => [200, [ROW]],
      'GET /api/retail/purchase-orders/3': () => [200, ORDER],
      'POST /api/retail/purchase-orders/3/close': () => [200, { ...ORDER, status: 'cancelled', closedAt: '2026-12-15T09:00:00Z' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open PO-3 from Shree Traders' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Close order' }));
    expect(await screen.findByText('Nothing came on this order, so it will be cancelled.')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'Close order' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(screen.getByTestId('retail-order-status')).toHaveTextContent('Cancelled'));
    expect(calls.some((c) => c.key === 'POST /api/retail/purchase-orders/3/close')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Goods received' })).not.toBeInTheDocument();
  });
});
