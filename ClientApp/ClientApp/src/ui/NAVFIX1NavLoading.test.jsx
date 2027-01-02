// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from '../AuthContext';
import { CapabilityProvider } from '../CapabilityContext';
import NavGroup from './NavGroup';

// As in the app: the menu comes after the sign-in.
function SignedIn({ children }) {
  return useAuth().user ? <div data-testid="signed-in">{children}</div> : null;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('NAVFIX1 no nav flash while loading', () => {
  it('hides NavGroup until /api/me/capabilities resolves, then shows only allowed items', async () => {
    let resolveCaps;
    vi.stubGlobal('fetch', vi.fn((url) => {
      if (String(url) === '/api/auth/me') return Promise.resolve({ ok: true, status: 200, json: async () => ({ email: 'a@b.test', roles: ['admin'] }) });
      if (String(url) === '/api/me/capabilities') return new Promise((resolve) => { resolveCaps = () => resolve({ ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) }); });
      return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    }));
    render(
      <MemoryRouter>
        <AuthProvider>
          <CapabilityProvider>
            <SignedIn><NavGroup label="Kitchen" items={[{ to: '/kitchen', label: 'Kitchen' }, { to: '/tables', label: 'Table view' }]} /></SignedIn>
          </CapabilityProvider>
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('signed-in')).toBeEmptyDOMElement();
    await waitFor(() => expect(resolveCaps).toBeDefined());
    resolveCaps();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Table view' })).toBeInTheDocument(), { timeout: 5000 });
    expect(screen.queryByText('Kitchen')).not.toBeInTheDocument();
  });
});
