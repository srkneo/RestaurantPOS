// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { AuthProvider } from '../AuthContext';
import { CapabilityProvider } from '../CapabilityContext';
import KitchenDisplay from './KitchenDisplay';
import SettingsPage from '../admin/SettingsPage';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const COUNTER_SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: false,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TKLFIX1 table-less outlet leftovers', () => {
  it('hides the Dine in legend pill on KitchenDisplay when tables is off', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url) === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'a@b.test', roles: ['admin'] }) };
      if (String(url) === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['kitchen-screen', 'tokens'] }) };
      if (String(url) === '/api/kitchen/orders') return { ok: true, status: 200, json: async () => [] };
      if (String(url) === '/api/store/settings') return { ok: true, status: 200, json: async () => COUNTER_SETTINGS };
      return { ok: true, status: 200, json: async () => [] };
    }));
    render(<MemoryRouter><I18nProvider><ToastProvider><AuthProvider><CapabilityProvider><KitchenDisplay /></CapabilityProvider></AuthProvider></ToastProvider></I18nProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Takeaway')).toBeInTheDocument());
    expect(screen.queryByText('Dine in')).not.toBeInTheDocument();
  });

  it('hides Dine-in orders checkbox and option in SettingsPage when tables is off', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url) === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'a@b.test', roles: ['admin'] }) };
      if (String(url) === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['kitchen-screen', 'tokens'] }) };
      if (String(url) === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'takeaway-counter', name: 'Takeaway counter' }) };
      if (String(url) === '/api/admin/settings') return { ok: true, status: 200, json: async () => COUNTER_SETTINGS };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    render(<MemoryRouter><I18nProvider><ToastProvider><AuthProvider><CapabilityProvider><SettingsPage /></CapabilityProvider></AuthProvider></ToastProvider></I18nProvider></MemoryRouter>);
    expect(await screen.findByLabelText('Takeaway orders', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Dine-in orders')).not.toBeInTheDocument();
  });
});
