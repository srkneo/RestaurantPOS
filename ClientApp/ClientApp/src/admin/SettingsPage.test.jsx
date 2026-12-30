// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SettingsPage from './SettingsPage';

const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'DineIn',
  takeawayNeedsName: true, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};

function mockApi(save = { ok: true, status: 200, json: async () => SETTINGS }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'restaurant', name: 'Restaurant' }) };
    if (options?.method === 'PUT') return save;
    return { ok: true, json: async () => SETTINGS };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Settings page', () => {
  it('loads the settings', async () => {
    mockApi();
    renderPage();
    expect(await screen.findByLabelText('Dine-in orders')).toBeChecked();
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Kolkata');
    expect(screen.getByLabelText('First token of the day')).toHaveValue(1);
    expect(screen.getByLabelText('POS starts with')).toHaveValue('DineIn');
  });

  // C9c: replaces 'applies a quick setup' - the quick setup was removed on purpose (the platform sets the outlet type).
  it('shows the outlet type and never calls the quick setup', async () => {
    const calls = mockApi();
    renderPage();
    expect(await screen.findByText('Outlet type: Restaurant (set by your provider)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Takeaway counter' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/admin/settings/preset')).toBe(false);
  });

  it('saves with numbers as numbers', async () => {
    const calls = mockApi();
    renderPage();
    fireEvent.change(await screen.findByLabelText('First token of the day'), { target: { value: '101' } });
    fireEvent.click(screen.getByLabelText('Ask the customer\'s name for takeaway'));
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(put.url).toBe('/api/admin/settings');
    expect(JSON.parse(put.options.body)).toEqual({ ...SETTINGS, firstToken: 101, takeawayNeedsName: false });
  });

  it('shows the server rule that was broken', async () => {
    mockApi({ ok: false, status: 400, json: async () => ({ errors: { ordertypes: ['Turn on at least one order type.'] } }) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Turn on at least one order type.')).toBeInTheDocument();
  });

  it('OFFA16a: the offline app leaves out what only the online version needs, and says what Dine-in does', async () => {
    window.AioDb = {};
    try {
      mockApi();
      renderPage();
      expect(await screen.findByText(/With Dine-in the shop works with tables/)).toBeInTheDocument();
      expect([screen.queryByText(/set by your provider/), screen.queryByLabelText('Time zone')]).toEqual([null, null]);
    } finally { delete window.AioDb; }
  });
});
