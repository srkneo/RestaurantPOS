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

const owner = { email: 'owner@pos.local', roles: ['admin'] };

function stubCapabilities(capabilities) {
  vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/me/capabilities'
    ? { ok: true, status: 200, json: async () => ({ capabilities }) }
    : { ok: false, status: 404, json: async () => ({}) })));
}

const renderGuarded = (capability) => render(
  <I18nProvider initialLang="en">
    <CapabilityProvider>
      <RequireCapability capability={capability}><p>Grocery page</p></RequireCapability>
    </CapabilityProvider>
  </I18nProvider>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

// FIX01 (Mahesh, 15 Dec 2026): a shop without grocery billing gets a grocery message on the /retail pages.
describe('RequireCapability for grocery billing (FIX01)', () => {
  it('says grocery billing is not switched on for this shop (negative)', async () => {
    auth.value = { user: owner };
    stubCapabilities(['tables', 'kitchen']);
    renderGuarded('retail');
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Grocery billing is not switched on for this shop.');
    expect(screen.queryByText('Grocery page')).not.toBeInTheDocument();
    expect(screen.queryByText('This feature is not in your plan. Ask your provider to switch it on.')).not.toBeInTheDocument();
  });

  it('keeps the general message for other capabilities and shows the page when grocery billing is on', async () => {
    auth.value = { user: owner };
    stubCapabilities(['tables']);
    renderGuarded('stock');
    expect(await screen.findByText('This feature is not in your plan. Ask your provider to switch it on.', {}, { timeout: 5000 })).toBeInTheDocument();

    cleanup();
    stubCapabilities(['retail']);
    renderGuarded('retail');
    expect(await screen.findByText('Grocery page', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});
