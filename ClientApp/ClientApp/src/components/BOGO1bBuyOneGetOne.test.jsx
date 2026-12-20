// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';
import { bogoIds, bogoFreeCount } from './buyOneGetOne';
import { billWhatsAppUrl } from './billShare';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

// BOGO1b (Mahesh, 13 Dec 2026): the Buy 1 Get 1 button in the bill window, its free count, and the bill line.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MENU = [
  { id: 1, name: 'Farmhouse Pizza', buyOneGetOne: true },
  { id: 2, name: 'Coke', buyOneGetOne: false },
];
const pizza = (quantity, variantId = 10, extra = {}) => ({ id: 100 + quantity, menuItemId: 1, variantId, quantity, ...extra });
const BILL = {
  id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', itemsTotal: 400, total: 210, discount: 0, buyOneGetOneValue: 200,
  amountPaid: 0, amountDue: 210, version: 1, payments: [], lines: [],
};

function mockApi(items) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ key: `${options?.method ?? 'GET'} ${url}`, body: options?.body ? JSON.parse(options.body) : undefined });
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (url === '/api/auth/me') return reply(200, { email: 'x@test.local', roles: ['cashier'] });
    if (url === '/api/print-settings') return reply(200, { paperWidth: 80, printLanguage: 'en' });
    if (url === '/api/orders/3/bill' && options?.method === 'POST') return reply(201, BILL);
    if (url === '/api/orders/3/bill') return reply(404, {});
    if (url === '/api/orders/3') return reply(200, { id: 3, orderType: 'DineIn', items });
    if (url === '/api/menuitems') return reply(200, MENU);
    return reply(404, {});
  }));
  return calls;
}

const renderDialog = () => render(
  <I18nProvider initialLang="en">
    <AuthProvider>
      <ToastProvider>
        <BillDialog orderId={3} onClose={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>,
);

describe('buy one get one count', () => {
  it('gives half of the same dish and size, rounded down', () => {
    const ids = bogoIds(MENU);
    expect(bogoFreeCount([pizza(1)], ids)).toBe(0);
    expect(bogoFreeCount([pizza(2)], ids)).toBe(1);
    expect(bogoFreeCount([pizza(3)], ids)).toBe(1);
    expect(bogoFreeCount([pizza(1), pizza(1)], ids)).toBe(1);
  });

  it('counts two sizes apart and skips unmarked, open, weighed and free lines', () => {
    const ids = bogoIds(MENU);
    expect(bogoFreeCount([pizza(1, 10), pizza(1, 11)], ids)).toBe(0);
    expect(bogoFreeCount([pizza(2, 10), pizza(3, 11)], ids)).toBe(2);
    expect(bogoFreeCount([{ menuItemId: 2, quantity: 4 }], ids)).toBe(0);
    expect(bogoFreeCount([pizza(2, 10, { isOpenItem: true })], ids)).toBe(0);
    expect(bogoFreeCount([pizza(2, 10, { complimentary: true })], ids)).toBe(0);
    expect(bogoFreeCount([pizza(2, 10, { measure: 0.5 })], ids)).toBe(0);
  });

  it('reads nothing from a bad menu answer', () => {
    expect(bogoIds({ message: 'error' }).size).toBe(0);
    expect(bogoFreeCount(null, bogoIds(MENU))).toBe(0);
  });

  it('has every text in English, Hindi and Gujarati', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('bogo.') || k.startsWith('menu.bogo') || ['print.bogo', 'share.billBogo'].includes(k));
    expect(keys.length).toBeGreaterThanOrEqual(7);
    for (const k of keys) {
      expect(hi[k], k).toBeTruthy();
      expect(gu[k], k).toBeTruthy();
    }
  });

  it('puts the offer in the WhatsApp bill', () => {
    const t = (key, values = {}) => en[key].replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
    const bill = { ...BILL, store: { restaurantName: 'Anand Pizza' }, lines: [{ itemName: 'Farmhouse Pizza', quantity: 2, amount: 400 }] };
    const text = decodeURIComponent(billWhatsAppUrl(bill, t).split('text=')[1]);
    expect(text).toContain('Buy 1 Get 1');
  });
});

describe('Buy 1 Get 1 in the bill window', () => {
  it('is hidden when no marked dish is on the order', async () => {
    const calls = mockApi([{ id: 1, menuItemId: 2, quantity: 4 }]);
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/orders/3/bill')).toBe(true));
    expect(screen.queryByTestId('bill-bogo')).not.toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/orders/3/bill').body).toEqual({});
  });

  it('starts on automatically, sends true without clicking, and shows the bill line', async () => {
    const calls = mockApi([pizza(2), pizza(3, 11)]);
    renderDialog();
    const button = await screen.findByTestId('bill-bogo');
    expect(button).toHaveTextContent('Buy 1 Get 1 (2 free)');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    expect(await screen.findByTestId('bill-bogo-line')).toHaveTextContent('-₹200.00');
    expect(calls.find((c) => c.key === 'POST /api/orders/3/bill').body).toEqual({ applyBuyOneGetOne: true });
  });

  it('sends false when turned off before making the bill', async () => {
    const calls = mockApi([pizza(2)]);
    renderDialog();
    const button = await screen.findByTestId('bill-bogo');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/orders/3/bill')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /api/orders/3/bill').body).toEqual({ applyBuyOneGetOne: false });
  });
});
