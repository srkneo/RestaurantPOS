// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const TABLES_OFF = 'Tables is not in your plan. Ask your provider to switch it on.';
const COUNTER = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: false, simpleCounter: false,
};

function mockPos(tablesResponse) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/menuitems') return { ok: true, status: 200, json: async () => [{ id: 3, name: 'Puff', price: 20, category: 'Bakery', isVeg: true }] };
    if (url === '/api/tables') return tablesResponse;
    if (url === '/api/store/settings') return { ok: true, status: 200, json: async () => COUNTER };
    if (url === '/api/orders') return { ok: true, status: 200, json: async () => ({ orderId: 7, tokenNumber: 12 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderPos = () => render(<MemoryRouter initialEntries={['/pos']}><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  try { localStorage.clear(); } catch { /* no storage */ }
});

// C7d: a business without tables gets 403 on /api/tables; the POS opens without tables and still takes takeaway orders.
describe('POS when the business has no tables', () => {
  it('a refused table list (403) still opens the menu and places a takeaway order', async () => {
    const calls = mockPos({ ok: false, status: 403, json: async () => ({ message: TABLES_OFF, capability: 'tables' }) });
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Add Puff' }));
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Order placed. Token 12')).toBeInTheDocument();
    const body = JSON.parse(calls.find((c) => c.url === '/api/orders' && c.options?.method === 'POST').options.body);
    expect(body).toMatchObject({ orderType: 'Takeaway' });
  });

  it('a server error on the table list (500) with no saved menu still shows the error with Try again', async () => {
    mockPos({ ok: false, status: 500, json: async () => ({}) });
    renderPos();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Puff' })).not.toBeInTheDocument();
  });
});
