// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import App from '../AppRouter';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] }, loading: false } }));
vi.mock('../AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => auth.value,
}));

function stubApi(capabilities = ['tables', 'feedback']) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities }) };
    if (url === '/api/licence/status') return { ok: true, status: 200, json: async () => ({ required: false }) };
    if (url === '/api/store/profile') return { ok: true, status: 200, json: async () => ({ restaurantName: 'Demo', outletName: 'Main' }) };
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

describe('Reports menu (ZR1)', () => {
  it.each(['admin', 'manager'])('%s sees Day report (Z report) first under Reports linking to /reports/day even without feedback', async (role) => {
    auth.value = { user: { email: `${role}@pos.local`, roles: [role] }, loading: false };
    stubApi([]);
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    const reportsToggle = within(nav).getByRole('button', { name: 'Reports' });
    fireEvent.click(reportsToggle);

    const dayLink = await within(nav).findByRole('link', { name: 'Day report (Z report)' }, { timeout: 5000 });
    const salesLink = within(nav).getByRole('link', { name: 'Reports' });
    expect(dayLink).toHaveAttribute('href', '/reports/day');
    expect(salesLink).toHaveAttribute('href', '/admin/reports');
    expect(within(nav).queryByRole('link', { name: 'Feedback' })).not.toBeInTheDocument();
    expect(dayLink.compareDocumentPosition(salesLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(['cashier', 'waiter', 'kitchen'])('%s does not see Reports or Day report (Z report)', async (role) => {
    auth.value = { user: { email: `${role}@pos.local`, roles: [role] }, loading: false };
    stubApi();
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    expect(within(nav).queryByRole('button', { name: 'Reports' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Day report (Z report)' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
  });
});
