// @vitest-environment jsdom
// OT2: names of the food truck, fruit and vegetable shop and meat and fish shop in English, Gujarati and Hindi.
// Written by Claude; mocks copied from OutletTypeNames.test.jsx (OT1b).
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
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: false,
};

const TYPES = {
  types: [
    { key: 'food-truck', name: 'Food truck', description: 'd', capabilities: ['stock'] },
    { key: 'fruit-veg-shop', name: 'Fruit and vegetable shop', description: 'd', capabilities: ['stock'] },
    { key: 'meat-fish-shop', name: 'Meat and fish shop', description: 'd', capabilities: ['stock'] },
    { key: 'food-van', name: 'Food van', description: 'd', capabilities: ['stock'] },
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('OutletTypeNamesMoreFood', () => {
  it('the three new types have exact names in en, gu and hi', () => {
    expect(en['outletTypes.food-truck']).toBe('Food truck');
    expect(en['outletTypes.fruit-veg-shop']).toBe('Fruit and vegetable shop');
    expect(en['outletTypes.meat-fish-shop']).toBe('Meat and fish shop');
    expect(gu['outletTypes.food-truck']).toBe('ફૂડ ટ્રક');
    expect(gu['outletTypes.fruit-veg-shop']).toBe('ફળ અને શાકભાજીની દુકાન');
    expect(gu['outletTypes.meat-fish-shop']).toBe('માંસ અને માછલીની દુકાન');
    expect(hi['outletTypes.food-truck']).toBe('फ़ूड ट्रक');
    expect(hi['outletTypes.fruit-veg-shop']).toBe('फल और सब्ज़ी की दुकान');
    expect(hi['outletTypes.meat-fish-shop']).toBe('मीट और मछली की दुकान');
  });

  it('outletTypeName uses the language and falls back for an unknown key', () => {
    const tHi = (key) => translate('hi', key);
    expect(outletTypeName(tHi, 'meat-fish-shop', 'Meat and fish shop')).toBe('मीट और मछली की दुकान');
    expect(outletTypeName(tHi, 'food-van', 'Food van')).toBe('Food van');
    const tEn = (key) => translate('en', key);
    expect(outletTypeName(tEn, 'food-truck', 'x')).toBe('Food truck');
  });

  it('Add business lists the new types in Gujarati and an unknown type by its server name', async () => {
    mockPlatform();
    render(<I18nProvider initialLang="gu"><ToastProvider><PlatformPage /></ToastProvider></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'બિઝનેસ ઉમેરો' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('option', { name: 'ફળ અને શાકભાજીની દુકાન' }, { timeout: 5000 })).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: 'ફૂડ ટ્રક' })).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: 'માંસ અને માછલીની દુકાન' })).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: 'Food van' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('option', { name: 'Fruit and vegetable shop' })).not.toBeInTheDocument();
  });

  it('Settings shows the fruit and vegetable shop in Hindi', async () => {
    mockSettings({ outletType: 'fruit-veg-shop', name: 'Fruit and vegetable shop' });
    render(<I18nProvider initialLang="hi"><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);
    expect(await screen.findByText('आउटलेट का प्रकार: फल और सब्ज़ी की दुकान (आपके प्रोवाइडर ने तय किया)', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(/Fruit and vegetable shop/)).not.toBeInTheDocument();
  });

  it('Settings shows the food truck in English', async () => {
    mockSettings({ outletType: 'food-truck', name: 'Food truck' });
    render(<I18nProvider initialLang="en"><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);
    expect(await screen.findByText('Outlet type: Food truck (set by your provider)', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});
