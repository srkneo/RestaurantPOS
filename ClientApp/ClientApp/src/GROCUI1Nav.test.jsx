// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import App from './AppRouter';
import { isGroceryOnly } from './CapabilityContext';
import { navKeyTarget } from './components/dialogKeys';

vi.mock('@microsoft/signalr', () => import('./test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] }, loading: false } }));
vi.mock('./AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => auth.value,
}));

function stubApi(capabilities) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities }) };
    if (url === '/api/licence/status') return { ok: true, status: 200, json: async () => ({ required: false }) };
    if (url === '/api/store/profile') return { ok: true, status: 200, json: async () => ({ restaurantName: 'Demo Mart', outletName: 'Main' }) };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
}

function renderApp() {
  window.history.pushState({}, '', '/help');
  return render(<App />);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] }, loading: false };
});

describe('GROCUI1 grocery-only navigation', () => {
  it('hides POS and Menu links for a grocery-only store while keeping Grocery billing and Grocery products', async () => {
    stubApi(['simple-counter', 'shifts', 'expenses', 'retail']);
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    expect(await within(nav).findByRole('button', { name: 'Grocery billing' }, { timeout: 5000 })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'POS' })).not.toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: 'Products & stock' }));
    expect(within(nav).queryByRole('link', { name: 'Menu' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Grocery products' })).toBeInTheDocument();
  });

  it('keeps POS and Menu links for a restaurant', async () => {
    stubApi(['tables', 'kitchen-screen', 'tokens']);
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    expect(await within(nav).findByRole('link', { name: 'POS' }, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: 'Menu & stock' }));
    expect(within(nav).getByRole('link', { name: 'Menu' })).toBeInTheDocument();
  });

  it('keeps POS, Menu and Grocery products when both retail and tables are enabled', async () => {
    stubApi(['retail', 'tables']);
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    expect(await within(nav).findByRole('link', { name: 'POS' }, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: 'Menu & stock' }));
    expect(within(nav).getByRole('link', { name: 'Menu' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Grocery products' })).toBeInTheDocument();
  });

  it.each([
    ['bakery', ['feedback', 'loyalty', 'stock', 'recipes', 'sell-by-weight', 'simple-counter', 'retail']],
    ['cloud kitchen', ['kitchen-screen', 'tokens', 'stock', 'recipes', 'retail']],
  ])('keeps POS and Menu for a %s without tables that also has grocery billing', async (_, capabilities) => {
    stubApi(capabilities);
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    expect(await within(nav).findByRole('button', { name: 'Grocery billing' }, { timeout: 5000 })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'POS' })).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: 'Menu & stock' }));
    expect(within(nav).getByRole('link', { name: 'Menu' })).toBeInTheDocument();
  });

  it('is not grocery-only while the features are not loaded or grocery billing is off (negative)', () => {
    const of = (keys) => ({ keys, has: (k) => keys === null || keys.includes(k) });
    expect(isGroceryOnly(of(['retail', 'shifts']))).toBe(true);
    expect(isGroceryOnly(of(null))).toBe(false);
    expect(isGroceryOnly(of(['shifts']))).toBe(false);
    expect(isGroceryOnly(of(['retail', 'tables']))).toBe(false);
    expect(isGroceryOnly(of(['retail', 'stock']))).toBe(false);
  });

  it('Alt+P opens the grocery counter in a grocery-only store and the POS everywhere else', () => {
    const altP = { altKey: true, code: 'KeyP', key: 'p' };
    const has = () => true;
    expect(navKeyTarget(altP, ['cashier'], has, true)).toBe('/retail/billing');
    expect(navKeyTarget(altP, ['admin'], has, false)).toBe('/pos');
    expect(navKeyTarget(altP, ['waiter'], has, true)).toBeNull();
    expect(navKeyTarget({ altKey: true, code: 'KeyO', key: 'o' }, ['cashier'], has, true)).toBeNull();
    expect(navKeyTarget({ altKey: true, code: 'KeyR', key: 'r' }, ['admin'], has, true)).toBe('/retail/reports');
    expect(navKeyTarget({ altKey: true, code: 'KeyO', key: 'o' }, ['cashier'], has, false)).toBe('/orders');
  });
});
