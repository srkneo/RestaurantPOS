// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';
import BillDialog from './BillDialog';
import { posKeyAction, posShortcutList } from './posKeys';
import { billKeyAction } from './dialogKeys';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// BILL2 (Mahesh, 13 Dec 2026): Bill only (no KOT) on the POS with Shift+F9; in the bill window Shift+C / Shift+U and the
// Paid exactly buttons record the whole amount due in cash / by UPI in one step. Waiters and paid bills get nothing.
const COUNTER = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};
const TEA = { id: 7, name: 'Tea', price: 20, category: 'Drinks', isVeg: true, variants: [], addOns: [], shortCode: 'T1' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const box = (id = 'box', tag = 'input') => {
  const el = document.createElement(tag);
  el.id = id;
  return el;
};
const press = (key, extra = {}, target = document.body) => fireEvent.keyDown(target, { key, ...extra });

describe('BILL2 keys', () => {
  it('Shift+F9 is Bill only on the POS, also while typing; F9 stays KOT & bill; Ctrl+Shift+F9 is left to the browser', () => {
    expect(posKeyAction({ key: 'F9', shiftKey: true, target: document.body })).toBe('billOnly');
    expect(posKeyAction({ key: 'F9', shiftKey: true, target: box() })).toBe('billOnly');
    expect(posKeyAction({ key: 'F9', target: document.body })).toBe('placeBill');
    expect(posKeyAction({ key: 'F9', shiftKey: true, ctrlKey: true, target: document.body })).toBeNull();
    expect(posKeyAction({ key: 'F9', shiftKey: true, altKey: true, target: document.body })).toBeNull();
    expect(posKeyAction({ key: 'F8', shiftKey: true, target: document.body })).toBeNull();
    expect(posKeyAction({ key: 'F10', shiftKey: true, target: document.body })).toBeNull();
  });

  it('the F1 list shows Shift+F9 only to people who can bill', () => {
    const rows = (canBill) => posShortcutList({ hasCodes: true, canTable: true, canType: true, canBill }).map(([k]) => k);
    expect(rows(true)).toContain('Shift+F9');
    expect(rows(false)).not.toContain('Shift+F9');
  });

  it('Shift+C and Shift+U pay exactly in the bill window; plain C and U still pick the method; never while typing', () => {
    expect(billKeyAction({ key: 'C', shiftKey: true, target: document.body })).toBe('cashExact');
    expect(billKeyAction({ key: 'U', shiftKey: true, target: document.body })).toBe('upiExact');
    expect(billKeyAction({ key: 'c', shiftKey: true, target: document.body })).toBe('cashExact');
    expect(billKeyAction({ key: 'c', target: document.body })).toBe('cash');
    expect(billKeyAction({ key: 'U', target: document.body })).toBe('upi');
    expect(billKeyAction({ key: 'C', shiftKey: true, target: box('bill-reference') })).toBeNull();
    expect(billKeyAction({ key: 'U', shiftKey: true, target: box('note', 'textarea') })).toBeNull();
    expect(billKeyAction({ key: 'C', shiftKey: true, ctrlKey: true, target: document.body })).toBeNull();
    expect(billKeyAction({ key: 'U', shiftKey: true, altKey: true, target: document.body })).toBeNull();
    expect(billKeyAction({ key: 'P', shiftKey: true, target: document.body })).toBe('print');
  });

  it('every language has the new texts with the same {amount} placeholder', () => {
    for (const dict of [en, gu, hi]) {
      for (const key of ['keys.billOnly', 'pos.billOnly', 'pos.printBillOnly', 'bill.exactGroup', 'bill.exactCash', 'bill.exactUpi']) {
        expect(typeof dict[key]).toBe('string');
        expect(dict[key].length).toBeGreaterThan(0);
      }
      expect(dict['bill.exactCash']).toContain('{amount}');
      expect(dict['bill.exactUpi']).toContain('{amount}');
    }
  });
});

function posApi({ roles = ['cashier'] } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ url, method, body: options?.body });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: `${roles[0]}@test.local`, roles }) };
    if (url === '/api/menuitems') return { ok: true, json: async () => [TEA] };
    if (url === '/api/tables') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return { ok: true, json: async () => COUNTER };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
    if (url === '/api/orders' && method === 'POST') return { ok: true, status: 200, json: async () => ({ orderId: 21, tokenNumber: 4 }) };
    if (url === '/api/orders/21/bill' && method === 'POST') return { ok: true, status: 201, json: async () => ({ id: 77, amountDue: 20 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderPos = () => render(
  <MemoryRouter initialEntries={['/pos']}>
    <I18nProvider initialLang="en"><AuthProvider><ToastProvider><POSMenu /></ToastProvider></AuthProvider></I18nProvider>
  </MemoryRouter>,
);
const posts = (calls, url) => calls.filter((c) => c.url === url && c.method === 'POST');
const opened = (open) => open.mock.calls.map(([u]) => String(u));

async function addTea(role = 'cashier') {
  await waitFor(() => expect(localStorage.getItem('pos-last-user')).toContain(role), { timeout: 5000 });
  fireEvent.click(await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 }));
}

describe('BILL2 Bill only on the POS', () => {
  it('the Bill only button places the order and prints only the bill, with no KOT in the print window', async () => {
    const calls = posApi();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();
    await addTea();
    fireEvent.click(screen.getByRole('button', { name: 'Bill only (no KOT)' }));
    await waitFor(() => expect(opened(open)).toContain('/print/bill/77?auto=1'));
    expect(posts(calls, '/api/orders')).toHaveLength(1);
    expect(posts(calls, '/api/orders/21/bill')).toHaveLength(1);
    expect(opened(open).some((u) => u.includes('kot'))).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('KOT & bill still prints the KOT with the bill (the old button is unchanged)', async () => {
    posApi();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();
    await addTea();
    fireEvent.click(screen.getByRole('button', { name: 'KOT & bill' }));
    await waitFor(() => expect(opened(open)).toContain('/print/bill/77?auto=1&kot=21'));
  });

  it('Shift+F9 does the same as the button', async () => {
    const calls = posApi();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();
    await addTea();
    press('F9', { shiftKey: true });
    await waitFor(() => expect(posts(calls, '/api/orders/21/bill')).toHaveLength(1));
    await waitFor(() => expect(opened(open)).toEqual(['/print/bill/77?auto=1']));
  });

  it('with auto-print KOT on, Bill only prints no KOT at all (negative)', async () => {
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'ble', widthMm: 58, autoPrintKot: true }));
    posApi();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderPos();
    await addTea();
    fireEvent.click(screen.getByRole('button', { name: 'Print bill only (no KOT)' }));
    await waitFor(() => expect(opened(open).some((u) => u.startsWith('/print/bill/77'))).toBe(true));
    expect(opened(open).some((u) => u.startsWith('/print/kot/') || u.includes('kot='))).toBe(false);
  });

  it('a waiter sees no Bill only button and Shift+F9 places nothing (negative)', async () => {
    const calls = posApi({ roles: ['waiter'] });
    renderPos();
    await addTea('waiter');
    expect(screen.queryByRole('button', { name: 'Bill only (no KOT)' })).not.toBeInTheDocument();
    press('F9', { shiftKey: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(posts(calls, '/api/orders')).toHaveLength(0);
  });

  it('the hint Shift+F9 shows on the button when hints are on, without changing its name', async () => {
    localStorage.setItem('pos-shortcut-hints', 'on');
    posApi();
    renderPos();
    await addTea();
    const button = screen.getByRole('button', { name: 'Bill only (no KOT)' });
    expect(button).toHaveTextContent('Shift+F9');
  });
});

const BILL = { id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', total: 105, discount: 0, amountPaid: 0, amountDue: 105, version: 1, payments: [] };
const PAID = { ...BILL, status: 'Paid', amountPaid: 105, amountDue: 0, version: 2, payments: [{ id: 1, method: 'Cash', amount: 105, change: 0 }] };

function billApi({ bill = BILL, payStatus = 200 } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'cashier@test.local', roles: ['cashier'] }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
    if (url === '/api/orders/3/bill' && method === 'GET') {
      return bill ? { ok: true, status: 200, json: async () => bill } : { ok: false, status: 404, json: async () => ({}) };
    }
    if (url === '/api/bills/7/payments' && method === 'POST') {
      if (payStatus !== 200) return { ok: false, status: payStatus, json: async () => ({ message: 'Changed by someone else' }) };
      return { ok: true, status: 200, json: async () => PAID };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderBill = () => render(
  <I18nProvider initialLang="en">
    <AuthProvider>
      <ToastProvider>
        <BillDialog orderId={3} onClose={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>,
);
const payments = (calls) => calls.filter((c) => c.url === '/api/bills/7/payments' && c.method === 'POST').map((c) => c.body);

describe('BILL2 Paid exactly in the bill window', () => {
  it('Shift+C records the whole amount in cash, with cash received = the amount', async () => {
    const calls = billApi();
    renderBill();
    await screen.findByRole('button', { name: 'Record payment' }, { timeout: 5000 });
    press('U');
    press('C', { shiftKey: true });
    await waitFor(() => expect(payments(calls)).toHaveLength(1));
    expect(payments(calls)[0]).toEqual({ method: 'Cash', amount: 105, tendered: 105, reference: null, version: 1 });
    expect(await screen.findByText('Paid in full')).toBeInTheDocument();
  });

  it('Shift+U records the whole amount by UPI, with no cash received', async () => {
    const calls = billApi();
    renderBill();
    await screen.findByRole('button', { name: 'Record payment' }, { timeout: 5000 });
    press('U', { shiftKey: true });
    await waitFor(() => expect(payments(calls)).toHaveLength(1));
    expect(payments(calls)[0]).toEqual({ method: 'Upi', amount: 105, tendered: null, reference: null, version: 1 });
  });

  it('the Paid exactly buttons show the amount and record it in one tap', async () => {
    const calls = billApi();
    renderBill();
    const group = await screen.findByRole('group', { name: 'Paid exactly' }, { timeout: 5000 });
    expect(within(group).getByRole('button', { name: 'Paid in cash \u20b9105.00' })).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('button', { name: 'Paid by UPI \u20b9105.00' }));
    await waitFor(() => expect(payments(calls)).toHaveLength(1));
    expect(payments(calls)[0]).toMatchObject({ method: 'Upi', amount: 105, tendered: null });
  });

  it('a paid bill has no Paid exactly buttons and Shift+C / Shift+U record nothing (negative)', async () => {
    const calls = billApi({ bill: PAID });
    renderBill();
    expect(await screen.findByText('Paid in full', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Paid exactly' })).not.toBeInTheDocument();
    press('C', { shiftKey: true });
    press('U', { shiftKey: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(payments(calls)).toHaveLength(0);
  });

  it('before the bill is made Shift+C records nothing (negative)', async () => {
    const calls = billApi({ bill: null });
    renderBill();
    await screen.findByRole('button', { name: 'Make bill' }, { timeout: 5000 });
    press('C', { shiftKey: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(payments(calls)).toHaveLength(0);
    expect(calls.some((c) => c.url === '/api/orders/3/bill' && c.method === 'POST')).toBe(false);
  });

  it('Shift+C typed in the amount box is text and records nothing (negative)', async () => {
    const calls = billApi();
    renderBill();
    await screen.findByRole('button', { name: 'Record payment' }, { timeout: 5000 });
    press('C', { shiftKey: true }, document.getElementById('bill-amount'));
    await new Promise((r) => setTimeout(r, 50));
    expect(payments(calls)).toHaveLength(0);
  });

  it('a bill changed by someone else shows the conflict and records nothing twice (negative)', async () => {
    const calls = billApi({ payStatus: 409 });
    renderBill();
    await screen.findByRole('button', { name: 'Record payment' }, { timeout: 5000 });
    press('C', { shiftKey: true });
    await waitFor(() => expect(payments(calls)).toHaveLength(1));
    expect(await screen.findByRole('button', { name: 'Record payment' })).toBeInTheDocument();
    expect(screen.queryByText('Paid in full')).not.toBeInTheDocument();
  });
});
