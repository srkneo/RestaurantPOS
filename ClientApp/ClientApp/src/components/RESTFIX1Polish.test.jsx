// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { I18nProvider } from '../i18n/I18nContext';
import { CapabilityProvider } from '../CapabilityContext';
import { AuthProvider, useAuth } from '../AuthContext';
import { useAdvanceOn } from './advanceOrders';
import RequireCapability from './RequireCapability';
import { tileActions } from './tableSections';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

function AdvanceProbe() {
  return <span>{useAdvanceOn() ? 'on' : 'off'}</span>;
}
// As in the app: the pages come after the sign-in.
function SignedIn({ children }) {
  return useAuth().user ? children : null;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RESTFIX1 restaurant UI polish', () => {
  it('does not fetch /api/advance-orders/settings while capabilities are loading or when advance-orders is off', async () => {
    const calls = [];
    let resolveCaps;
    vi.stubGlobal('fetch', vi.fn((url) => {
      calls.push(String(url));
      if (String(url) === '/api/auth/me') return Promise.resolve({ ok: true, status: 200, json: async () => ({ email: 'a@b.test', roles: ['admin'] }) });
      if (String(url) === '/api/me/capabilities') return new Promise((resolve) => { resolveCaps = () => resolve({ ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) }); });
      return Promise.resolve({ ok: false, status: 403, json: async () => ({}) });
    }));
    render(<I18nProvider><AuthProvider><CapabilityProvider><SignedIn><AdvanceProbe /></SignedIn></CapabilityProvider></AuthProvider></I18nProvider>);
    await waitFor(() => expect(calls).toContain('/api/me/capabilities'));
    expect(calls).not.toContain('/api/advance-orders/settings');
    resolveCaps();
    await waitFor(() => expect(screen.getByText('off')).toBeInTheDocument());
    expect(calls).not.toContain('/api/advance-orders/settings');
  });

  it('uses circle-check instead of sign-out icon for Customer left and renders RequireCapability inside <main>', async () => {
    const left = tileActions('Paid', ['cashier']).find((a) => a.key === 'left');
    expect(left.icon).toBe('circle-check');

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url) === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'a@b.test', roles: ['admin'] }) };
      if (String(url) === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    render(<I18nProvider><AuthProvider><CapabilityProvider><RequireCapability capability="offers"><div>secret</div></RequireCapability></CapabilityProvider></AuthProvider></I18nProvider>);
    expect(await screen.findByRole('main', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('keeps form-select appearance reset, mobile stacked search/code and left-aligned mobile staff actions', () => {
    expect(read('../theme.css')).toContain('.form-select { -webkit-appearance: none; appearance: none; }');
    expect(read('./POSMenu.css')).toContain('.pos-field-code { flex: 1 1 100%; min-width: 0; }');
    expect(read('../admin/StaffPage.css')).toContain('.pos-staff-actions { justify-content: flex-start; }');
  });
});
