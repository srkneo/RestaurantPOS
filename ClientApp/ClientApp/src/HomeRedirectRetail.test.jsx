// @vitest-environment jsdom
// RTL06 (Mahesh, 15 Dec 2026): a grocery store or supermarket (grocery billing on, no tables) opens the grocery counter
// after sign-in; a restaurant, even one with grocery billing switched on, still opens the POS.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HomeRedirect } from './AppRouter';
import { CapabilityProvider } from './CapabilityContext';

vi.mock('@microsoft/signalr', () => import('./test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: null, loading: false } }));
vi.mock('./AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => auth.value,
}));

function stubCapabilities(capabilities) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/me/capabilities') {
      return capabilities === null
        ? { ok: false, status: 500, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ capabilities }) };
    }
    if (url === '/api/licence/status') return { ok: true, status: 200, json: async () => ({ required: false }) };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
}

function renderAs(roles, capabilities) {
  auth.value = { user: { email: 'owner@shop.local', roles }, loading: false };
  stubCapabilities(capabilities);
  return render(
    <CapabilityProvider>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/pos" element={<h1>POS screen</h1>} />
          <Route path="/retail/billing" element={<h1>Grocery counter</h1>} />
          <Route path="/kitchen" element={<h1>Kitchen screen</h1>} />
        </Routes>
      </MemoryRouter>
    </CapabilityProvider>,
  );
}

const GROCERY = ['simple-counter', 'shifts', 'expenses', 'retail'];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null, loading: false };
});

describe('HomeRedirect for a grocery store (RTL06)', () => {
  it('sends the owner of a grocery store to the grocery counter', async () => {
    renderAs(['admin'], GROCERY);
    expect(await screen.findByRole('heading', { name: 'Grocery counter' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'POS screen' })).not.toBeInTheDocument();
  });

  it('sends a cashier of a grocery store to the grocery counter', async () => {
    renderAs(['cashier'], GROCERY);
    expect(await screen.findByRole('heading', { name: 'Grocery counter' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('keeps a restaurant with tables on the POS even when grocery billing is on', async () => {
    renderAs(['admin'], ['tables', 'kitchen-screen', 'retail']);
    expect(await screen.findByRole('heading', { name: 'POS screen' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('keeps a shop without grocery billing on the POS', async () => {
    renderAs(['admin'], ['simple-counter', 'shifts']);
    expect(await screen.findByRole('heading', { name: 'POS screen' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('opens the POS when the features could not be loaded', async () => {
    renderAs(['admin'], null);
    expect(await screen.findByRole('heading', { name: 'POS screen' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('keeps a kitchen-only user on the kitchen screen', async () => {
    renderAs(['kitchen'], GROCERY);
    expect(await screen.findByRole('heading', { name: 'Kitchen screen' }, { timeout: 5000 })).toBeInTheDocument();
  });
});
