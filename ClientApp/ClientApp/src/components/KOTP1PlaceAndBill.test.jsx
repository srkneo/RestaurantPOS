// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// KOTP1: one tap places the order (KOT) and then makes and prints the bill; the bill stays unpaid.
const COUNTER = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function stubApi({ roles = null, bill = { status: 200, body: { id: 77, amountDue: 90 } }, again = null } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ url, method, body: options?.body });
    if (url === '/api/auth/me') {
      return roles
        ? { ok: true, status: 200, json: async () => ({ email: `${roles[0]}@test.local`, roles }) }
        : { ok: false, status: 401, json: async () => ({}) };
    }
    if (url === '/api/menuitems') return { ok: true, json: async () => [{ id: 3, name: 'Fries', price: 90, category: 'Sides', isVeg: true }] };
    if (url === '/api/tables') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return { ok: true, json: async () => COUNTER };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
    if (url === '/api/orders' && method === 'POST') return { ok: true, status: 200, json: async () => ({ orderId: 21, tokenNumber: 4 }) };
    if (url === '/api/orders/21/bill' && method === 'POST') return { ok: bill.status < 300, status: bill.status, json: async () => bill.body };
    if (url === '/api/orders/21/bill' && again) return { ok: true, status: 200, json: async () => again };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

function renderPos(withAuth = false) {
  const pos = <ToastProvider><POSMenu /></ToastProvider>;
  return render(
    <MemoryRouter initialEntries={['/pos']}>
      <I18nProvider>{withAuth ? <AuthProvider>{pos}</AuthProvider> : pos}</I18nProvider>
    </MemoryRouter>,
  );
}

const posts = (calls, url) => calls.filter((c) => c.url === url && c.method === 'POST');

async function addFries() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add Fries' }, { timeout: 5000 }));
}

describe('KOTP1 KOT & bill on the POS', () => {
  it('places the order, then makes the bill with no discount and opens its print once', async () => {
    const calls = stubApi();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();

    await addFries();
    fireEvent.click(screen.getByRole('button', { name: 'KOT & bill' }));

    // BUGFIX5: one print window with the KOT first, then the bill.
    await waitFor(() => expect(open).toHaveBeenCalledWith('/print/bill/77?auto=1&kot=21', '_blank', 'noopener'));
    expect(open).toHaveBeenCalledTimes(1);
    expect(posts(calls, '/api/orders')).toHaveLength(1);
    const billPosts = posts(calls, '/api/orders/21/bill');
    expect(billPosts).toHaveLength(1);
    expect(JSON.parse(billPosts[0].body)).toEqual({});
    const orderAt = calls.findIndex((c) => c.url === '/api/orders' && c.method === 'POST');
    const billAt = calls.findIndex((c) => c.url === '/api/orders/21/bill' && c.method === 'POST');
    expect(orderAt).toBeLessThan(billAt);
    expect(await screen.findByText('Bill made and sent to print.')).toBeInTheDocument();
    // The bill stays unpaid: no bill window opens, payment is taken later as today.
    expect(screen.queryByRole('button', { name: 'Make bill' })).not.toBeInTheDocument();
  });

  it('says KOT & print bill when this device has a direct printer', async () => {
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'ble', widthMm: 58 }));
    stubApi();
    renderPos();

    expect(await screen.findByRole('button', { name: 'KOT & print bill' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'KOT & bill' })).not.toBeInTheDocument();
  });

  it('prints the bill that is already there for a billed running tab', async () => {
    stubApi({ bill: { status: 409, body: { code: 'already-billed' } }, again: { id: 88, amountDue: 150 } });
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();

    await addFries();
    fireEvent.click(screen.getByRole('button', { name: 'KOT & bill' }));

    await waitFor(() => expect(open).toHaveBeenCalledWith('/print/bill/88?auto=1&kot=21', '_blank', 'noopener'));
  });

  it('a waiter without bill rights sees only Place order (negative)', async () => {
    stubApi({ roles: ['waiter'] });
    renderPos(true);

    await waitFor(() => expect(localStorage.getItem('pos-last-user')).toContain('waiter'), { timeout: 5000 });
    expect(await screen.findByRole('button', { name: 'Place order' }, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'KOT & bill' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'KOT & print bill' })).not.toBeInTheDocument();
  });

  it('a failed bill keeps the placed order and shows why (negative)', async () => {
    const calls = stubApi({ bill: { status: 500, body: { message: 'Billing is down' } } });
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();

    await addFries();
    fireEvent.click(screen.getByRole('button', { name: 'KOT & bill' }));

    expect(await screen.findByText('Billing is down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bill & pay' })).toBeInTheDocument();
    expect(posts(calls, '/api/orders')).toHaveLength(1);
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByText(/saved on this till/)).not.toBeInTheDocument();
  });

  it('a double tap makes one order and one bill (negative)', async () => {
    const calls = stubApi();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();

    await addFries();
    const button = screen.getByRole('button', { name: 'KOT & bill' });
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(posts(calls, '/api/orders')).toHaveLength(1);
    expect(posts(calls, '/api/orders/21/bill')).toHaveLength(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  // PRNWAIT1: the printer has no paper or is off and gives no answer. The order and the bill are saved, and the next order can start.
  it('a printer that never answers does not hold the sale (negative)', async () => {
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'app', appPrinter: '00:11:22:33:44:55', widthMm: 58, autoPrintKot: true }));
    const startPrint = vi.fn();
    vi.stubGlobal('AioPrinter', { listPaired: () => '[]', print: () => { throw new Error('The page may not wait.'); }, startPrint });
    const calls = stubApi({ roles: ['admin'], bill: { status: 200, body: { id: 77, amountDue: 90 } } });
    renderPos(true);

    await addFries();
    fireEvent.click(await screen.findByRole('button', { name: 'KOT & print bill' }, { timeout: 5000 }));

    expect(await screen.findByText('Bill made and sent to print.')).toBeInTheDocument();
    expect(posts(calls, '/api/orders/21/bill')).toHaveLength(1);
    expect(screen.queryByText('Placing order...')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Fries' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled());
  });
});
