// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import App, { HomeRedirect } from './AppRouter';

vi.mock('@microsoft/signalr', () => import('./test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: null, loading: false } }));
vi.mock('./AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => auth.value,
}));

function stubApi({ licenceRequired = false } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/licence/status') return { ok: true, status: 200, json: async () => ({ required: licenceRequired }) };
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: [] }) };
    if (url === '/api/about') return { ok: true, status: 200, json: async () => ({ version: '2.5.5', companyName: 'Vyom Solutions', shopPc: licenceRequired }) };
    if (url === '/api/signup/plans') return { ok: true, status: 200, json: async () => ({ signupOpen: !licenceRequired }) };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
}

function renderAppAtRoot() {
  window.history.pushState({}, '', '/');
  return render(<App />);
}

function renderHomeRedirect() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<h1>Login screen</h1>} />
        <Route path="/pos" element={<h1>POS screen</h1>} />
        <Route path="/platform" element={<h1>Platform screen</h1>} />
        <Route path="/kitchen" element={<h1>Kitchen screen</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null, loading: false };
  window.history.pushState({}, '', '/');
});

describe('HomeRedirect (FRONT1)', () => {
  it('shows the public front page on / when signed out on the cloud and hides app header/footer', async () => {
    stubApi({ licenceRequired: false });
    renderAppAtRoot();

    expect(await screen.findByRole('heading', { level: 1, name: 'One POS for every counter.' }, { timeout: 5000 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Help' })).not.toBeInTheDocument();
  });

  it('redirects signed-out visitors to /login on a shop PC (licence required)', async () => {
    stubApi({ licenceRequired: true });
    renderAppAtRoot();

    expect(await screen.findByRole('button', { name: 'Sign in' }, { timeout: 5000 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(screen.queryByRole('heading', { level: 1, name: 'One POS for every counter.' })).not.toBeInTheDocument();
  });

  it('redirects signed-in owner to /pos', async () => {
    auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] }, loading: false };
    stubApi({ licenceRequired: false });
    renderHomeRedirect();

    expect(await screen.findByRole('heading', { name: 'POS screen' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('redirects signed-in platform user to /platform', async () => {
    auth.value = { user: { email: 'platform@pos.local', roles: ['platform'] }, loading: false };
    stubApi({ licenceRequired: false });
    renderHomeRedirect();

    expect(await screen.findByRole('heading', { name: 'Platform screen' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('redirects kitchen-only user to /kitchen', async () => {
    auth.value = { user: { email: 'kitchen@pos.local', roles: ['kitchen'] }, loading: false };
    stubApi({ licenceRequired: false });
    renderHomeRedirect();

    expect(await screen.findByRole('heading', { name: 'Kitchen screen' }, { timeout: 5000 })).toBeInTheDocument();
  });
});
