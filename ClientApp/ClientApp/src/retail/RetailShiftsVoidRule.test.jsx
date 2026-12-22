// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailShiftsPage from './RetailShiftsPage';

// P6-02b (Mahesh, 15 Dec 2026): the owner switches the manager PIN rule on the shifts page; a cashier never sees it.
const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] } };
});

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, body });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(body);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailShiftsPage /></ToastProvider></I18nProvider>);
const RULE = 'A cashier needs a manager PIN to take an item off, clear a bill or remove a held bill';

describe('Manager PIN rule on the shifts page', () => {
  it('shows the saved rule and switches it off and on', async () => {
    const calls = mockApi({
      'GET /api/retail/shifts/current': () => [200, { shiftsRequired: false, shift: null }],
      'GET /api/retail/shifts': () => [200, []],
      'GET /api/retail/settings': () => [200, { shiftsRequired: false, voidPinRequired: true }],
      'PUT /api/retail/settings': (body) => [200, { shiftsRequired: false, voidPinRequired: body.voidPinRequired }],
    });
    show();
    const box = await screen.findByLabelText(RULE, {}, { timeout: 5000 });
    await waitFor(() => expect(box).toBeChecked());
    fireEvent.click(box);
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /api/retail/settings')?.body).toEqual({ voidPinRequired: false }));
    expect(await screen.findByText('Cashiers can take things off a bill without a PIN.')).toBeInTheDocument();
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(await screen.findByText('Cashiers now need a manager PIN to take things off a bill.')).toBeInTheDocument();
  });

  it('keeps the box as it was when saving fails (negative)', async () => {
    mockApi({
      'GET /api/retail/shifts/current': () => [200, { shiftsRequired: false, shift: null }],
      'GET /api/retail/shifts': () => [200, []],
      'GET /api/retail/settings': () => [200, { shiftsRequired: false, voidPinRequired: false }],
      'PUT /api/retail/settings': () => [500, {}],
    });
    show();
    const box = await screen.findByLabelText(RULE, {}, { timeout: 5000 });
    fireEvent.click(box);
    await waitFor(() => expect(box).not.toBeDisabled());
    expect(box).not.toBeChecked();
  });

  it('is not shown to a cashier (negative)', async () => {
    auth.value = { user: { email: 'cashier@pos.local', roles: ['cashier'] } };
    mockApi({ 'GET /api/retail/shifts/current': () => [200, { shiftsRequired: false, shift: null }] });
    show();
    await screen.findByTestId('retail-shift-state', {}, { timeout: 5000 });
    expect(screen.queryByLabelText(RULE)).not.toBeInTheDocument();
  });
});
