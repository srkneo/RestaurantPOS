// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { CapabilityProvider } from '../CapabilityContext';
import RequireCapability from './RequireCapability';

const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const OFF = 'This feature is not in your plan. Ask your provider to switch it on.';
const owner = { email: 'owner@pos.local', roles: ['admin'] };

function stubCapabilities(impl) {
  const fn = vi.fn(async (url) => {
    if (url === '/api/me/capabilities') return impl();
    return { ok: false, status: 404, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

const list = (capabilities) => async () => ({ ok: true, status: 200, json: async () => ({ capabilities }) });

const renderGuarded = (capability) => render(
  <I18nProvider>
    <CapabilityProvider>
      <RequireCapability capability={capability}><p>Stock page</p></RequireCapability>
    </CapabilityProvider>
  </I18nProvider>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

describe('RequireCapability (C8)', () => {
  it('shows not in your plan instead of the page when the business does not have it', async () => {
    auth.value = { user: owner };
    stubCapabilities(list(['tables']));
    renderGuarded('stock');
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(OFF);
    expect(screen.queryByText('Stock page')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('shows the page when the business has it', async () => {
    auth.value = { user: owner };
    stubCapabilities(list(['stock']));
    renderGuarded('stock');
    expect(await screen.findByText('Stock page')).toBeInTheDocument();
    expect(screen.queryByText(OFF)).not.toBeInTheDocument();
  });

  it('does not show the page before the server answered', async () => {
    auth.value = { user: owner };
    let resolve;
    stubCapabilities(() => new Promise((r) => { resolve = r; }));
    renderGuarded('stock');
    expect(screen.queryByText('Stock page')).not.toBeInTheDocument();
    expect(screen.queryByText(OFF)).not.toBeInTheDocument();
    resolve({ ok: true, status: 200, json: async () => ({ capabilities: [] }) });
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.queryByText('Stock page')).not.toBeInTheDocument();
  });

  it('shows the page when the server cannot be reached (the server still refuses what is off)', async () => {
    auth.value = { user: owner };
    stubCapabilities(async () => { throw new TypeError('Failed to fetch'); });
    renderGuarded('stock');
    expect(await screen.findByText('Stock page')).toBeInTheDocument();
  });

  it('a page without a capability is always shown', async () => {
    auth.value = { user: owner };
    stubCapabilities(list([]));
    renderGuarded(undefined);
    expect(screen.getByText('Stock page')).toBeInTheDocument();
  });
});
