// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { CapabilityProvider } from '../CapabilityContext';
import SettingsPage from './SettingsPage';

// FIX7: Settings sections that belong to a capability show only when the business has it (C8 list).
const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const owner = { email: 'owner@pos.local', roles: ['admin'] };

const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: true,
};

function mockApi(capabilities) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/me/capabilities') {
      return capabilities === null
        ? { ok: false, status: 500, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ capabilities }) };
    }
    if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'dairy', name: 'Dairy' }) };
    if (options?.method === 'PUT') return { ok: true, status: 200, json: async () => JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => SETTINGS };
  }));
  return calls;
}

const renderPage = () => render(<CapabilityProvider><I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider></CapabilityProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

describe('Settings per feature (FIX7)', () => {
  it('without tokens there is no first token setting and the section is called Business day', async () => {
    auth.value = { user: owner };
    mockApi(['stock', 'sell-by-weight', 'simple-counter']);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Business day' })).toBeInTheDocument();
    expect(screen.queryByLabelText('First token of the day')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Tokens and business day' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('New day starts at (hour 0–23)')).toHaveValue(4);
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Kolkata');
  });

  it('saving without tokens sends the saved first token back unchanged', async () => {
    auth.value = { user: owner };
    const calls = mockApi(['stock', 'simple-counter']);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Business day' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(put.url).toBe('/api/admin/settings');
    expect(JSON.parse(put.options.body)).toEqual(SETTINGS);
  });

  it('with tokens the first token setting and its heading are shown', async () => {
    auth.value = { user: owner };
    const calls = mockApi(['tables', 'tokens', 'kitchen-screen']);
    renderPage();
    expect(await screen.findByLabelText('First token of the day')).toHaveValue(1);
    expect(screen.getByRole('heading', { name: 'Tokens and business day' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Business day' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/me/capabilities')).toBe(true);
  });

  it('when the feature list cannot be read the first token setting is shown', async () => {
    auth.value = { user: owner };
    mockApi(null);
    renderPage();
    expect(await screen.findByLabelText('First token of the day')).toHaveValue(1);
    expect(screen.getByRole('heading', { name: 'Tokens and business day' })).toBeInTheDocument();
  });
});
