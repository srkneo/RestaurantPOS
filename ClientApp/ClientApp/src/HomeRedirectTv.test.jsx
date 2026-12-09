// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HomeRedirect } from './AppRouter';
import { isTvApp } from './ui/tvApp';

vi.mock('@microsoft/signalr', () => import('./test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: null, loading: false } }));
vi.mock('./AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => auth.value,
}));

// KDS3: on an Android TV the app opens the pairing screen when nobody is signed in; phones keep the front page / login.
function stubApi({ licenceRequired = false } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/licence/status') return { ok: true, status: 200, json: async () => ({ required: licenceRequired }) };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
}

function renderAt() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<h1>Login screen</h1>} />
        <Route path="/pair" element={<h1>Pair screen</h1>} />
        <Route path="/pos" element={<h1>POS screen</h1>} />
        <Route path="/kitchen" element={<h1>Kitchen screen</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete window.AioApp;
  auth.value = { user: null, loading: false };
});

describe('KDS3 Android TV start path', () => {
  it('TV app and nobody signed in -> /pair (cloud and shop PC)', async () => {
    window.AioApp = { isTv: () => true };
    stubApi({ licenceRequired: false });
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Pair screen' })).toBeInTheDocument();
    cleanup();
    stubApi({ licenceRequired: true });
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Pair screen' })).toBeInTheDocument();
  });

  it('phone app (isTv false) signed out on a shop PC still goes to /login', async () => {
    window.AioApp = { isTv: () => false };
    stubApi({ licenceRequired: true });
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Login screen' })).toBeInTheDocument();
  });

  it('a paired kitchen screen on the TV still lands on /kitchen', async () => {
    window.AioApp = { isTv: () => true };
    auth.value = { user: { email: 'k@pos.local', roles: ['kitchen'] }, loading: false };
    stubApi();
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Kitchen screen' })).toBeInTheDocument();
  });

  it('isTvApp is false in a browser, for an older app and when the app throws', () => {
    expect(isTvApp()).toBe(false);
    window.AioApp = { getAddress: () => '' };
    expect(isTvApp()).toBe(false);
    window.AioApp = { isTv: () => { throw new Error('bridge gone'); } };
    expect(isTvApp()).toBe(false);
    window.AioApp = { isTv: () => 'true' };
    expect(isTvApp()).toBe(false);
  });
});
