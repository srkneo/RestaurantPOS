// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

// P6-01b (Mahesh, 15 Dec 2026): the counter shows the cashier's shift, and says so when the owner asks for a shift first.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SALT = { id: 2, name: 'Salt 1 kg', localName: null, shortCode: 'SALT', unit: 'pack', mrp: 25, sellingPrice: 25, gstRate: 5, barcodes: [] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: null, phone: null, gstin: null, header: null, footer: null };

function mockApi(shiftAnswer) {
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const routes = {
      'GET /api/retail/discounts': [200, []],
      'GET /api/retail/store': [200, STORE],
      'GET /api/retail/sales/held': [200, []],
      'GET /api/retail/shifts/current': shiftAnswer,
      'GET /api/retail/products/code/SALT': [200, SALT],
      'POST /api/retail/sales/quote': [400, { message: 'skip' }],
      'POST /api/retail/sales': [400, { message: 'Open your shift before taking payment.' }],
    };
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: route[0] < 300, status: route[0], json: async () => route[1] };
  }));
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);

describe('Grocery counter and shifts', () => {
  it('shows the open shift with a link to it', async () => {
    mockApi([200, { shiftsRequired: true, shift: { id: 7, openedAt: '2026-12-15T03:30:00Z' } }]);
    show();
    const bar = await screen.findByTestId('retail-shift-bar', {}, { timeout: 5000 });
    expect(bar).toHaveTextContent('Your shift is open since');
    expect(screen.getByRole('link', { name: 'See shift' })).toHaveAttribute('href', '/retail/shifts');
    expect(screen.queryByTestId('retail-shift-needed')).not.toBeInTheDocument();
  });

  it('asks the cashier to open a shift when the owner wants one first', async () => {
    mockApi([200, { shiftsRequired: true, shift: null }]);
    show();
    const needed = await screen.findByTestId('retail-shift-needed', {}, { timeout: 5000 });
    expect(needed).toHaveTextContent('Open your shift before taking payment.');
    expect(screen.getByRole('link', { name: 'Open shift' })).toHaveAttribute('href', '/retail/shifts');
  });

  it('works as before when shifts are off or cannot be read (negative)', async () => {
    mockApi([500, {}]);
    show();
    const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
    expect(screen.queryByTestId('retail-shift-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('retail-shift-needed')).not.toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'SALT' } });
    fireEvent.submit(box.closest('form'));
    expect(await screen.findByTestId('retail-line-2')).toHaveTextContent('Salt 1 kg');
  });
});
