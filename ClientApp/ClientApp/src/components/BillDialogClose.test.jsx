// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { CapabilityProvider } from '../CapabilityContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';

// FIX9: the bill window has an X (Close) in its title row and closes on Esc, both exactly like the bottom Close.
// The Tip section shows only for a business with the tips feature (GET /api/me/capabilities, C8).
const BILL = {
  id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', total: 500, discount: 0, amountPaid: 0, amountDue: 500,
  version: 1, payments: [],
};
const WITH_BILL = { 'GET /api/orders/3/bill': { status: 200, body: BILL } };

// routes: { 'GET /api/orders/3/bill': {status, body}, 'POST /api/...': ... }; capabilities: the list, or null = the server cannot answer (500).
function mockApi(routes, capabilities, roles = ['cashier']) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push({ key, body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'x@test.local', roles }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: true }) };
    if (url === '/api/me/capabilities') {
      return capabilities === null
        ? { ok: false, status: 500, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ capabilities }) };
    }
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const r = typeof route === 'function' ? route() : route;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
  }));
  return calls;
}

const renderDialog = (props = {}) => render(
  <I18nProvider initialLang="en">
    <AuthProvider>
      <CapabilityProvider>
        <ToastProvider>
          <BillDialog orderId={3} onClose={() => {}} {...props} />
        </ToastProvider>
      </CapabilityProvider>
    </AuthProvider>
  </I18nProvider>
);

const changes = (calls) => calls.filter((c) => !c.key.startsWith('GET '));
const billLoaded = () => screen.findByRole('heading', { name: 'Bill INV/26-27/000007' }, { timeout: 5000 });
const capabilitiesAsked = (calls) => waitFor(() => expect(calls.map((c) => c.key)).toContain('GET /api/me/capabilities'));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Bill window close button (FIX9)', () => {
  it('the X sits in the title row and closes the bill window without saving anything', async () => {
    const calls = mockApi(WITH_BILL, ['tables', 'tips']);
    const onClose = vi.fn();
    renderDialog({ onClose });
    const heading = await billLoaded();
    const closeButtons = within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' });
    expect(closeButtons).toHaveLength(2);
    const header = heading.closest('.pos-dialog-header');
    expect(header).not.toBeNull();
    expect(within(header).getByRole('button', { name: 'Close' })).toBe(closeButtons[0]);
    fireEvent.click(closeButtons[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(changes(calls)).toEqual([]);
  });

  it('the bottom Close does the same as the X', async () => {
    const calls = mockApi(WITH_BILL, ['tables', 'tips']);
    const onClose = vi.fn();
    renderDialog({ onClose });
    await billLoaded();
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' })[1]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(changes(calls)).toEqual([]);
  });

  it('Esc closes the bill window without saving anything', async () => {
    const calls = mockApi(WITH_BILL, ['tables', 'tips']);
    const onClose = vi.fn();
    renderDialog({ onClose });
    await billLoaded();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(changes(calls)).toEqual([]);
  });

  it('before the bill is made the X closes the window and makes no bill', async () => {
    const calls = mockApi({}, ['tables', 'tips']);
    const onClose = vi.fn();
    renderDialog({ onClose });
    expect(await screen.findByRole('button', { name: 'Make bill' }, { timeout: 5000 })).toBeInTheDocument();
    const header = screen.getByRole('heading', { name: 'Bill' }).closest('.pos-dialog-header');
    expect(header).not.toBeNull();
    fireEvent.click(within(header).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(changes(calls)).toEqual([]);
  });
});

describe('Tip section and the tips feature (FIX9)', () => {
  it('without the tips feature there is no Tip section', async () => {
    const calls = mockApi(WITH_BILL, ['tables', 'tokens']);
    renderDialog();
    await billLoaded();
    await capabilitiesAsked(calls);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add tip' })).not.toBeInTheDocument());
    expect(screen.queryByLabelText('Tip amount')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save tip' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print bill' })).toBeInTheDocument();
    expect(changes(calls)).toEqual([]);
  });

  it('with the tips feature the Tip section is shown and saves a tip', async () => {
    const calls = mockApi({
      ...WITH_BILL,
      'POST /api/bills/7/tips': { status: 201, body: { id: 1, billId: 7, tokenNumber: 4, method: 'Cash', amount: 20, waiterName: 'Ravi' } },
    }, ['tables', 'tips']);
    renderDialog();
    await billLoaded();
    await capabilitiesAsked(calls);
    fireEvent.click(await screen.findByRole('button', { name: 'Add tip' }));
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Waiter'), { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save tip' }));
    expect(await screen.findByText('Tip of ₹20.00 saved for Ravi.')).toBeInTheDocument();
    expect(changes(calls).map((c) => c.key)).toEqual(['POST /api/bills/7/tips']);
    expect(changes(calls)[0].body).toEqual({ method: 'Cash', amount: 20, waiterName: 'Ravi' });
  });

  it('when the capability list cannot be read (offline till) the Tip section stays', async () => {
    const calls = mockApi(WITH_BILL, null);
    renderDialog();
    await billLoaded();
    await capabilitiesAsked(calls);
    expect(await screen.findByRole('button', { name: 'Add tip' })).toBeInTheDocument();
  });
});
