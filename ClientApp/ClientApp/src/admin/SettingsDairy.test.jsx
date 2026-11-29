// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SettingsPage from './SettingsPage';

const DAIRY = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// C9c: a dairy shop's outlet type comes from the platform; the owner no longer picks a quick setup.
describe('Dairy shop outlet type', () => {
  it('shows the dairy outlet type and no quick setup button', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/admin/settings/outlet-type'
      ? { ok: true, status: 200, json: async () => ({ outletType: 'dairy', name: 'Dairy' }) }
      : { ok: true, status: 200, json: async () => DAIRY })));
    render(<I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);
    expect(await screen.findByText('Outlet type: Dairy (set by your provider)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dairy shop' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Dine-in orders')).not.toBeChecked();
  });
});
