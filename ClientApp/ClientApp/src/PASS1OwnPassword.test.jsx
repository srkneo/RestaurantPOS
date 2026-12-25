// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import App from './AppRouter';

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

const as = (role) => { auth.value = { user: { email: `${role}@pos.local`, roles: [role] }, loading: false }; };

// PASS1 (owner, 24 Dec 2026)
describe('PASS1 a cashier or waiter changes the own password', () => {
  it.each(['cashier', 'waiter'])('%s opens the Password page with the key button', async (role) => {
    as(role);
    stubApi(['tables', 'kitchen-screen', 'tokens']);
    renderApp();
    fireEvent.click(await screen.findByRole('link', { name: 'Change password' }, { timeout: 5000 }));
    expect(await screen.findByLabelText('Current password')).toHaveAttribute('type', 'password');
    expect(screen.getByText('Forgot your password? The owner gives you a new one under Admin → Staff.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'Old#2026x' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'New#2026x' } });
    fireEvent.change(screen.getByLabelText('Type the new password again'), { target: { value: 'New#2026x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Password changed. Other devices are signed out.')).toBeInTheDocument();
    expect(fetch.mock.calls.find((c) => c[0] === '/api/auth/password')[1].body).toBe('{"currentPassword":"Old#2026x","newPassword":"New#2026x"}');
  });

  it.each(['admin', 'kitchen'])('%s has no such button: the owner has Security, the kitchen screen is shared (negative)', async (role) => {
    as(role);
    stubApi(['tables', 'kitchen-screen', 'tokens']);
    renderApp();
    expect(await screen.findByRole('button', { name: 'Sign out' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Change password' })).not.toBeInTheDocument();
  });
});
