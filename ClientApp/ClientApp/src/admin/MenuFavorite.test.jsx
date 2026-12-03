// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import MenuPage from './MenuPage';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: { roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const CATEGORIES = [{ id: 1, name: 'Snacks', sortOrder: 1, isActive: true }];
const ITEMS = [
  { id: 10, name: 'Samosa', price: 15, categoryId: 1, category: 'Snacks', description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 1, isFavorite: false },
  { id: 11, name: 'Dhokla', price: 30, categoryId: 1, category: 'Snacks', description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 2, isFavorite: true },
];

function mockApi(putImpl) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return putImpl ? putImpl(url, options) : { ok: true, status: 200, json: async () => ({ id: 10, isFavorite: true }) };
    if (url.endsWith('/categories')) return { ok: true, json: async () => CATEGORIES };
    if (url.endsWith('/stations')) return { ok: true, json: async () => [] };
    return { ok: true, json: async () => ITEMS };
  }));
  return calls;
}

function renderMenu() {
  render(<MemoryRouter><I18nProvider><ToastProvider><MenuPage /></ToastProvider></I18nProvider></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { roles: ['admin'] } };
});

describe('Menu page favourites (FAV1)', () => {
  it('toggles star button and calls PUT /favorite', async () => {
    const calls = mockApi();
    renderMenu();
    const samosaRow = (await screen.findByText('Samosa', {}, { timeout: 5000 })).closest('tr');
    const starBtn = within(samosaRow).getByRole('button', { name: 'Add to favourites' });
    fireEvent.click(starBtn);
    expect(await within(samosaRow).findByRole('button', { name: 'Remove from favourites' })).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(put.url).toBe('/api/admin/menu/items/10/favorite');
    expect(JSON.parse(put.options.body)).toEqual({ isFavorite: true });
  });

  it('shows limit toast and reverts when 25th favourite returns 400', async () => {
    mockApi(async () => ({ ok: false, status: 400, json: async () => ({ message: 'You can have up to 24 favourite dishes. Remove one first.' }) }));
    renderMenu();
    const samosaRow = (await screen.findByText('Samosa', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(samosaRow).getByRole('button', { name: 'Add to favourites' }));
    expect(await screen.findByText('You can have up to 24 favourite dishes. Remove one first.')).toBeInTheDocument();
    expect(within(samosaRow).getByRole('button', { name: 'Add to favourites' })).toBeInTheDocument();
  });

  it.each(['cashier', 'waiter', 'kitchen'])('hides star buttons for %s', async (role) => {
    auth.value = { user: { roles: [role] } };
    mockApi();
    renderMenu();
    await screen.findByText('Samosa', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'Add to favourites' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove from favourites' })).not.toBeInTheDocument();
  });
});
