// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';
import SettingsPage from '../admin/SettingsPage';
import { heldKey, holdOrder } from './heldOrders';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, openItemMaxPrice: 2000,
};
const TEA = { id: 7, name: 'Tea', price: 20, category: 'Drinks', isVeg: true, isAvailable: true, variants: [], addOns: [] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function stubApi({ orderOk = true, offline = false } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
    const method = opts?.method ?? 'GET';
    calls.push({ url, method, body: opts?.body ? JSON.parse(opts.body) : null });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'c@test.local', tenantId: 1, outletId: 1, roles: ['cashier'] }) };
    if (url === '/api/menuitems') return { ok: true, json: async () => [TEA] };
    if (url === '/api/tables') return { ok: true, json: async () => [{ id: 1, tableNumber: 'T1', status: 'Free' }] };
    if (url === '/api/store/settings') return { ok: true, json: async () => SETTINGS };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
    if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'restaurant', name: 'Restaurant' }) };
    if (url === '/api/admin/settings') {
      if (method === 'PUT') return { ok: true, status: 200, json: async () => JSON.parse(opts.body) };
      return { ok: true, status: 200, json: async () => SETTINGS };
    }
    if (url === '/api/orders' && method === 'POST') {
      if (offline) throw new Error('offline');
      if (!orderOk) return { ok: false, status: 403, json: async () => ({ message: 'Wrong PIN' }) };
      return { ok: true, status: 200, json: async () => ({ orderId: 91, tokenNumber: 5 }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

function renderPos() {
  return render(
    <MemoryRouter initialEntries={['/pos']}>
      <I18nProvider>
        <AuthProvider>
          <ToastProvider><POSMenu /></ToastProvider>
        </AuthProvider>
      </I18nProvider>
    </MemoryRouter>,
  );
}

describe('OPEN1b POS and Settings flows', () => {
  it('cashier adds open item with PIN, sends openName and approverPin, handles 403 and held pin-only flow', async () => {
    const calls = stubApi({ orderOk: false });
    renderPos();
    await screen.findByTestId('pos-open-item');

    fireEvent.click(screen.getByTestId('pos-open-item'));
    expect(screen.getByRole('dialog', { name: 'Add an open item' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Add an open item' })).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Add an open item' })).toBeNull();
    fireEvent.click(screen.getByTestId('pos-open-item'));
    const dlg = screen.getByRole('dialog', { name: 'Add an open item' });
    fireEvent.change(within(dlg).getByLabelText('Name'), { target: { value: 'Cake topping' } });
    fireEvent.change(within(dlg).getByLabelText('Price (₹)'), { target: { value: '350' } });
    fireEvent.change(within(dlg).getByLabelText('Manager PIN'), { target: { value: '1234' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Add' }));
    expect(screen.queryByRole('dialog', { name: 'Add an open item' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Wrong PIN')).toBeInTheDocument();
    const post1 = calls.find((c) => c.url === '/api/orders' && c.method === 'POST');
    expect(post1.body.approverPin).toBe('1234');
    expect(post1.body.items[0]).toMatchObject({ openName: 'Cake topping', openPrice: 350 });

    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    const pinDlg = await screen.findByRole('dialog');
    fireEvent.change(within(pinDlg).getByLabelText('Manager PIN'), { target: { value: '4321' } });
    fireEvent.click(within(pinDlg).getByRole('button', { name: 'OK' }));
    expect(await screen.findByText('PIN noted. Press Place order again.')).toBeInTheDocument();

    const key = heldKey({ tenantId: 1, outletId: 1 });
    holdOrder(key, {
      cart: [{ key: 'open-1', id: 0, open: true, name: 'Candle pack', price: 90, quantity: 1, note: '' }],
      orderType: 'Takeaway',
    }, [TEA]);
    cleanup();
    stubApi({ orderOk: true, offline: true });
    renderPos();
    await screen.findByTestId('pos-open-item');
    fireEvent.click(await screen.findByRole('button', { name: 'Held (1)' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Held orders' })).getByRole('button', { name: 'Resume' }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    const pinDlg2 = await screen.findByRole('dialog');
    fireEvent.change(within(pinDlg2).getByLabelText('Manager PIN'), { target: { value: '4321' } });
    fireEvent.click(within(pinDlg2).getByRole('button', { name: 'OK' }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('An open item added by a cashier needs the server. Try again when the connection is back.')).toBeInTheDocument();
  });

  it('SettingsPage shows and saves openItemMaxPrice', async () => {
    const calls = stubApi();
    render(<I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);
    const input = await screen.findByLabelText('Highest price of one open item (₹)', {}, { timeout: 5000 });
    expect(input).toHaveValue(2000);
    fireEvent.change(input, { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/settings' && c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.url === '/api/admin/settings' && c.method === 'PUT');
    expect(put.body.openItemMaxPrice).toBe(5000);
  });
});
