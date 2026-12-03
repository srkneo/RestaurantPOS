// @vitest-environment jsdom
// OT1: outlet type names in English, Gujarati and Hindi. Written by Aider in OT1; OT1b (Claude) fixed the fetch mocks,
// waits for the types to load, and the Hindi text.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider, translate } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PlatformPage from './PlatformPage';
import SettingsPage from './SettingsPage';
import { outletTypeName } from './outletTypeName';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';

const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};

const TYPES = {
  types: [
    { key: 'sweet-shop', name: 'Sweet and farsan shop', description: 'd', capabilities: ['stock'] },
    { key: 'night-club', name: 'Night club', description: 'd', capabilities: ['stock'] },
  ],
  capabilities: [{ key: 'stock', name: 'Stock', description: 'd', dependsOn: [] }],
};

function mockPlatform() {
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (options?.method) return { ok: true, status: 200, json: async () => ({}) };
    if (url === '/api/platform/outlet-types') return { ok: true, status: 200, json: async () => TYPES };
    return { ok: true, status: 200, json: async () => [] };
  }));
}

function mockSettings(outletType) {
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => outletType };
    if (options?.method) return { ok: true, status: 200, json: async () => SETTINGS };
    return { ok: true, status: 200, json: async () => SETTINGS };
  }));
}

const KEYS = ['restaurant', 'cafe', 'takeaway-counter', 'cloud-kitchen', 'bakery', 'dairy', 'sweet-shop', 'ice-cream-parlour', 'juice-bar', 'tea-stall', 'pan-shop', 'food-truck', 'fruit-veg-shop', 'meat-fish-shop'];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('OutletTypeNames', () => {
  it('every type key has a name in en, gu and hi', () => {
    for (const key of KEYS) {
      for (const file of [en, gu, hi]) {
        expect(typeof file[`outletTypes.${key}`]).toBe('string');
        expect(file[`outletTypes.${key}`].trim()).not.toBe('');
      }
    }
    expect(en['outletTypes.sweet-shop']).toBe('Sweet and farsan shop');
    expect(gu['outletTypes.pan-shop']).toBe('પાનનો ગલ્લો');
    expect(hi['outletTypes.tea-stall']).toBe('चाय और कॉफ़ी की दुकान');
  });

  it('outletTypeName uses the language and falls back to the server name', () => {
    const t = (key) => translate('gu', key);
    expect(outletTypeName(t, 'sweet-shop', 'Sweet and farsan shop')).toBe('મીઠાઈ અને ફરસાણની દુકાન');
    expect(outletTypeName(t, 'night-club', 'Night club')).toBe('Night club');
    expect(outletTypeName(t, 'custom', 'Custom')).toBe('Custom');
    const tEn = (key) => translate('en', key);
    expect(outletTypeName(tEn, 'juice-bar', 'x')).toBe('Juice bar');
  });

  it('Add business shows the types in Gujarati', async () => {
    mockPlatform();
    render(<I18nProvider initialLang="gu"><ToastProvider><PlatformPage /></ToastProvider></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'બિઝનેસ ઉમેરો' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('option', { name: 'મીઠાઈ અને ફરસાણની દુકાન' })).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: 'Night club' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('option', { name: 'Sweet and farsan shop' })).not.toBeInTheDocument();
  });

  it('Settings shows the type in Hindi', async () => {
    mockSettings({ outletType: 'pan-shop', name: 'Pan shop' });
    render(<I18nProvider initialLang="hi"><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);
    expect(await screen.findByText('आउटलेट का प्रकार: पान की दुकान (आपके प्रोवाइडर ने तय किया)')).toBeInTheDocument();
    expect(screen.queryByText(/Pan shop/)).not.toBeInTheDocument();
  });

  it('Settings falls back for custom', async () => {
    mockSettings({ outletType: 'custom', name: 'Custom' });
    render(<I18nProvider initialLang="en"><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);
    expect(await screen.findByText('Outlet type: Custom (set by your provider)')).toBeInTheDocument();
  });
});
