// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

// P6-04b (Mahesh, 15 Dec 2026): the counter reads a weighing scale's label: the product by its PLU and the kg on the label.
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: ['cashier'] } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TOMATO = { id: 9, name: 'Tomato loose', localName: null, shortCode: null, plu: 101, unit: 'kg', mrp: 40, sellingPrice: 40, gstRate: 0, barcodes: [] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: null, phone: null, gstin: null, header: null, footer: null };
const LABEL = '2100101007507';

function mockApi({ scaleLabels = true, scale = [200, { product: TOMATO, quantity: 0.75, labelAmount: null }] } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ method, url });
    const key = `${method} ${url.split('?')[0]}`;
    const routes = {
      'GET /api/retail/discounts': [200, []],
      'GET /api/retail/store': [200, STORE],
      'GET /api/retail/sales/held': [200, []],
      'GET /api/retail/shifts/current': [200, { shiftsRequired: false, shift: null }],
      'GET /api/retail/settings': [200, { shiftsRequired: false, voidPinRequired: false, scaleLabels, scalePrefix: '21', scaleValue: 'weight' }],
      [`GET /api/retail/products/code/${LABEL}`]: [404, { message: 'No product has this barcode or short code.' }],
      [`GET /api/retail/products/scale/${LABEL}`]: scale,
      'GET /api/retail/products': [200, []],
      'POST /api/retail/sales/quote': [500, {}],
    };
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: route[0] < 300, status: route[0], json: async () => route[1] };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);

async function scan(code) {
  const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
  fireEvent.change(box, { target: { value: code } });
  fireEvent.submit(box.closest('form'));
}

describe('Grocery counter and weighing scale labels', () => {
  it('adds the product of a scale label with the kg it shows', async () => {
    const calls = mockApi();
    show();
    await scan(LABEL);
    await screen.findByTestId('retail-line-9');
    expect(screen.getByLabelText('Quantity of Tomato loose')).toHaveValue(0.75);
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹30.00');
    expect(calls.some((c) => c.url === `/api/retail/products/scale/${LABEL}`)).toBe(true);
  });

  it('two scale labels of the same item add up', async () => {
    mockApi();
    show();
    await scan(LABEL);
    await screen.findByTestId('retail-line-9');
    await scan(LABEL);
    await screen.findByDisplayValue('1.5');
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹60.00');
  });

  it('shows the reason for a bad scale label and adds nothing (negative)', async () => {
    mockApi({ scale: [404, { message: 'No product has PLU 101. Add the PLU to the product under Grocery products.' }] });
    show();
    await scan(LABEL);
    expect(await screen.findByText('No product has PLU 101. Add the PLU to the product under Grocery products.')).toBeInTheDocument();
    expect(screen.queryByTestId('retail-line-9')).not.toBeInTheDocument();
  });

  it('does not ask for a scale label when the owner has them off (negative)', async () => {
    const calls = mockApi({ scaleLabels: false });
    show();
    await scan(LABEL);
    expect(await screen.findByText(`Nothing found for ${LABEL}.`, { exact: false })).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/retail/products/scale/'))).toBe(false);
  });
});
