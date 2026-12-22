// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

// P6-02b (Mahesh, 15 Dec 2026): with the owner's PIN rule on, a cashier needs a manager PIN to take an item off, clear the
// bill or remove a held bill. A manager does it without a PIN and it is still written down.
const auth = { value: { user: { roles: ['cashier'] } } };
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { roles: ['cashier'] } };
});

const SALT = { id: 2, name: 'Salt 1 kg', localName: null, shortCode: 'SALT', unit: 'pack', mrp: 25, sellingPrice: 25, gstRate: 5, barcodes: [] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: null, phone: null, gstin: null, header: null, footer: null };
const HELD = [{ id: 31, holdName: 'Aunty', lines: 2, total: 81, heldAt: '2026-12-15T05:00:00Z' }];

function mockApi({ rule = true, voidAnswer = [201, { id: 1, approvedBy: 'Meena' }], deleteAnswer = [204, null] } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ method, url, body: options?.body ? JSON.parse(options.body) : null, headers: options?.headers ?? {} });
    const key = `${method} ${url.split('?')[0]}`;
    const routes = {
      'GET /api/retail/discounts': [200, []],
      'GET /api/retail/store': [200, STORE],
      'GET /api/retail/sales/held': [200, HELD],
      'GET /api/retail/shifts/current': [200, { shiftsRequired: false, shift: null }],
      'GET /api/retail/settings': [200, { shiftsRequired: false, voidPinRequired: rule }],
      'GET /api/retail/products/code/SALT': [200, SALT],
      'POST /api/retail/sales/quote': [400, { message: 'skip' }],
      'POST /api/retail/voids': voidAnswer,
      'DELETE /api/retail/sales/31': deleteAnswer,
    };
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: route[0] < 300, status: route[0], json: async () => route[1] };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);

async function addSalt() {
  const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
  fireEvent.change(box, { target: { value: 'SALT' } });
  fireEvent.submit(box.closest('form'));
  await screen.findByTestId('retail-line-2');
}

describe('Grocery counter manager PIN', () => {
  it('asks a cashier for the manager PIN before taking an item off', async () => {
    const calls = mockApi();
    show();
    await addSalt();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Salt 1 kg' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Manager PIN to take off Salt 1 kg');
    // Negative: a PIN that is not 4 to 6 digits is not sent.
    fireEvent.change(within(dialog).getByLabelText('Manager PIN'), { target: { value: '12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Allow' }));
    expect(await within(dialog).findByText('Type the 4 to 6 digit PIN.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/retail/voids')).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('Manager PIN'), { target: { value: '1234' } });
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), { target: { value: 'changed mind' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Allow' }));
    expect(await screen.findByText('Done. Allowed by Meena.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('retail-line-2')).not.toBeInTheDocument());
    const sent = calls.find((c) => c.method === 'POST' && c.url === '/api/retail/voids').body;
    expect(sent).toMatchObject({ kind: 'line', productId: 2, quantity: 1, pin: '1234', reason: 'changed mind' });
  });

  it('keeps the item and shows the server message for a wrong PIN (negative)', async () => {
    mockApi({ voidAnswer: [403, { code: 'wrong-pin', message: 'Wrong manager PIN.' }] });
    show();
    await addSalt();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Salt 1 kg' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Manager PIN'), { target: { value: '9999' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Allow' }));
    expect(await within(dialog).findByText('Wrong manager PIN.')).toBeInTheDocument();
    expect(screen.getByTestId('retail-line-2')).toBeInTheDocument();
  });

  it('needs the PIN to clear the bill too', async () => {
    const calls = mockApi();
    show();
    await addSalt();
    fireEvent.click(screen.getByRole('button', { name: 'Clear bill' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Manager PIN to clear this bill');
    fireEvent.change(within(dialog).getByLabelText('Manager PIN'), { target: { value: '1234' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(screen.queryByTestId('retail-line-2')).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/retail/voids').body).toMatchObject({ kind: 'bill', lines: 1, amount: 25 });
  });

  it('sends the PIN in a header when a held bill is removed', async () => {
    const calls = mockApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Held bills (1)' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Manager PIN to remove held bill Aunty' });
    expect(within(dialog).queryByLabelText('Reason (optional)')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Manager PIN'), { target: { value: '1234' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Allow' }));
    expect(await screen.findByText('Held bill removed.')).toBeInTheDocument();
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del.url).toBe('/api/retail/sales/31');
    expect(del.headers['X-Manager-Pin']).toBe('1234');
  });

  it('lets a manager take an item off without a PIN and still writes it down', async () => {
    auth.value = { user: { roles: ['manager'] } };
    const calls = mockApi();
    show();
    await addSalt();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Salt 1 kg' }));
    await waitFor(() => expect(screen.queryByTestId('retail-line-2')).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/retail/voids').body).toMatchObject({ kind: 'line', pin: null });
  });

  it('asks nothing and writes nothing when the rule is off (negative)', async () => {
    const calls = mockApi({ rule: false });
    show();
    await addSalt();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Salt 1 kg' }));
    await waitFor(() => expect(screen.queryByTestId('retail-line-2')).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/retail/voids')).toBe(false);
  });
});
