// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { AuthProvider } from '../AuthContext';
import { CapabilityProvider } from '../CapabilityContext';
import SetupPage from './SetupPage';
import SettingsPage from './SettingsPage';

const SHOP_CAPS = ['stock', 'sell-by-weight', 'simple-counter', 'shifts', 'credit-notes', 'expenses'];

const SHOP_SETTINGS = {
  timeZone: 'Asia/Kolkata',
  businessDayStartHour: 4,
  dineInEnabled: false,
  takeawayEnabled: true,
  deliveryEnabled: false,
  defaultOrderType: 'Takeaway',
  takeawayNeedsName: false,
  maxItemQuantity: 99,
  firstToken: 1,
  kitchenScreenEnabled: false,
  simpleCounter: true,
  menuTextSize: 'normal',
  touchSize: 'normal',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  try { localStorage.clear(); } catch { /* no storage */ }
});

function stubShopApi() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const u = String(url);
    if (u === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'qa@vyom.test', roles: ['admin'] }) };
    if (u === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: SHOP_CAPS }) };
    if (u === '/api/admin/store') return { ok: true, status: 200, json: async () => ({ restaurantName: 'QA Fruit Veg', outletName: 'Main', phone: '9429549007' }) };
    if (u === '/api/admin/menu/items') return { ok: true, status: 200, json: async () => [{ id: 1, name: 'Potato', sellUnit: 'kg' }] };
    if (u === '/api/staff') return { ok: true, status: 200, json: async () => [{ id: 'a', email: 'qa@vyom.test' }] };
    if (u === '/api/admin/billing-settings') return { ok: true, status: 200, json: async () => ({ taxMode: 'None', upiId: null }) };
    if (u === '/api/admin/settings' || u === '/api/store/settings') return { ok: true, status: 200, json: async () => SHOP_SETTINGS };
    return { ok: true, status: 200, json: async () => [] };
  }));
}

describe('FVGFIX1 kitchen-free shop copy', () => {
  it('shows shop wording on SetupPage when kitchen-screen is off', async () => {
    stubShopApi();
    render(
      <MemoryRouter>
        <I18nProvider>
          <ToastProvider>
            <AuthProvider>
              <CapabilityProvider>
                <SetupPage />
              </CapabilityProvider>
            </AuthProvider>
          </ToastProvider>
        </I18nProvider>
      </MemoryRouter>
    );
    expect(await screen.findByText('Give each cashier and manager their own sign-in.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Print a test bill on your thermal printer (58 or 80 mm).')).toBeInTheDocument();
    expect(screen.queryByText(/captain/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/KOT/)).not.toBeInTheDocument();
  });

  it('shows neutral text size hint and billing touch size label on SettingsPage when kitchen-screen is off', async () => {
    stubShopApi();
    render(
      <MemoryRouter>
        <I18nProvider>
          <ToastProvider>
            <AuthProvider>
              <CapabilityProvider>
                <SettingsPage />
              </CapabilityProvider>
            </AuthProvider>
          </ToastProvider>
        </I18nProvider>
      </MemoryRouter>
    );
    expect(await screen.findByText('Touch size on the billing screen', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Small fits long names; large is easier to read from a distance.')).toBeInTheDocument();
    expect(screen.queryByText(/Kathiyawadi Thali/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/kitchen screens/i)).not.toBeInTheDocument();
  });
});
