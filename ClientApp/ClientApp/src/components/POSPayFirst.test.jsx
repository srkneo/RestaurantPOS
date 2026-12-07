// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../AuthContext';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const BASE_SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: false,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function setupMock({ roles = ['cashier'], payFirst = true }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: `${roles[0]}@test.local`, roles }) };
    if (url === '/api/menuitems') return { ok: true, json: async () => [{ id: 3, name: 'Vada Pav', price: 25, category: 'Snacks', isVeg: true }] };
    if (url === '/api/tables') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return { ok: true, json: async () => ({ ...BASE_SETTINGS, payFirst }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false, smallChangeLimit: 5, tokensReady: true }) };
    if (url === '/api/orders') return { ok: true, status: 200, json: async () => ({ orderId: 7, tokenNumber: 12 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderPos = () => render(
  <MemoryRouter initialEntries={['/pos']}>
    <I18nProvider>
      <AuthProvider>
        <ToastProvider>
          <POSMenu />
        </ToastProvider>
      </AuthProvider>
    </I18nProvider>
  </MemoryRouter>,
);

describe('POS pay-first setting', () => {
  it('opens BillDialog after Place order for a cashier when payFirst is true', async () => {
    const calls = setupMock({ roles: ['cashier'], payFirst: true });
    renderPos();

    await waitFor(() => expect(localStorage.getItem('pos-last-user')).toContain('cashier'), { timeout: 5000 });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Vada Pav' }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));

    expect(await screen.findByText('Order placed. Token 12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bill & pay' })).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url === '/api/orders/7/bill')).toBe(true));
    expect(await screen.findByRole('button', { name: 'Make bill' })).toBeInTheDocument();
  });

  it('does not open BillDialog after Place order when payFirst is false', async () => {
    const calls = setupMock({ roles: ['cashier'], payFirst: false });
    renderPos();

    await waitFor(() => expect(localStorage.getItem('pos-last-user')).toContain('cashier'), { timeout: 5000 });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Vada Pav' }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));

    expect(await screen.findByText('Order placed. Token 12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bill & pay' })).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/orders/7/bill')).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('never opens BillDialog for a waiter even when payFirst is true', async () => {
    const calls = setupMock({ roles: ['waiter'], payFirst: true });
    renderPos();

    await waitFor(() => expect(localStorage.getItem('pos-last-user')).toContain('waiter'), { timeout: 5000 });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Vada Pav' }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));

    expect(await screen.findByText('Order placed. Token 12')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bill & pay' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/orders/7/bill')).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
