// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import CustomersPage from './CustomersPage';

// CPN1b1 (Mahesh, 13 Dec 2026): a manager puts a loyalty guest in a customer group.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const asha = { id: 1, name: 'Asha', phone: '9825012345', points: 12, visits: 3, spent: 1250, lastVisitAt: '2026-11-19T10:00:00Z', consentAt: '2026-11-01T10:00:00Z', groupId: null };
const GROUPS = [{ id: 5, name: 'Staff', discountPercent: 15, guests: 0 }, { id: 6, name: 'Students', discountPercent: 10, guests: 2 }];
const SETTINGS = { enabled: true, rupeesPerPoint: 100, pointValue: 1 };

function mockApi(routes, roles) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push({ key, body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'x@test.local', roles }) };
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, body] = route();
    return { ok: status < 300, status, json: async () => body };
  }));
  return calls;
}

const show = () => render(
  <I18nProvider initialLang="en"><AuthProvider><ToastProvider><CustomersPage /></ToastProvider></AuthProvider></I18nProvider>,
);

const base = {
  'GET /api/customers': () => [200, [asha]],
  'GET /api/customers/settings': () => [200, SETTINGS],
  'PUT /api/customers/1': () => [200, asha],
};

describe('Customer group on the Loyalty guests page', () => {
  it('a manager puts a guest in a group', async () => {
    const calls = mockApi({ ...base, 'GET /api/offers/groups': () => [200, GROUPS], 'PUT /api/offers/guests/1/group': () => [200, { customerId: 1, groupId: 5 }] }, ['manager']);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    const pick = await within(dialog).findByLabelText('Customer group');
    expect(Array.from(pick.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['No group', 'Staff (15%)', 'Students (10%)']);
    fireEvent.change(pick, { target: { value: '5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/offers/guests/1/group')).toBe(true));
    expect(calls.find((c) => c.key === 'PUT /api/offers/guests/1/group').body).toEqual({ groupId: 5 });
  });

  it('saving without changing the group sends nothing to offers (negative)', async () => {
    const calls = mockApi({ ...base, 'GET /api/offers/groups': () => [200, GROUPS] }, ['manager']);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByLabelText('Customer group');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/customers/1')).toBe(true));
    expect(calls.some((c) => c.key.startsWith('PUT /api/offers/'))).toBe(false);
  });

  it('says so when the group could not be saved (negative)', async () => {
    mockApi({ ...base, 'GET /api/offers/groups': () => [200, GROUPS], 'PUT /api/offers/guests/1/group': () => [400, { message: 'Choose a customer group of this business.' }] }, ['manager']);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(await within(dialog).findByLabelText('Customer group'), { target: { value: '6' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The guest was saved, but the customer group was not. Please try again.')).toBeInTheDocument();
  });

  it('a cashier sees no group pick and the groups are not read (negative)', async () => {
    const calls = mockApi({ ...base, 'GET /api/offers/groups': () => [200, GROUPS] }, ['cashier']);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha' }, { timeout: 5000 }));
    expect(within(screen.getByRole('dialog')).queryByLabelText('Customer group')).toBeNull();
    expect(calls.some((c) => c.key === 'GET /api/offers/groups')).toBe(false);
  });

  it('no pick when the groups cannot be read (negative)', async () => {
    mockApi({ ...base, 'GET /api/offers/groups': () => [403, { message: 'off' }] }, ['manager']);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha' }, { timeout: 5000 }));
    expect(within(screen.getByRole('dialog')).queryByLabelText('Customer group')).toBeNull();
  });
});
