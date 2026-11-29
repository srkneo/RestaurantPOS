// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SettingsPage from './SettingsPage';

// C9c: the outlet type is set by the platform. The owner sees it, has no quick setup and no feature switches,
// and the stored kitchen screen / simple counter values go back to the server unchanged.
const CAFE = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: true, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: false,
};
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mockApi({ settings = CAFE, type = ok({ outletType: 'cafe', name: 'Cafe' }), save = ok(CAFE) } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/admin/settings/outlet-type') {
      if (type instanceof Error) throw type;
      return type;
    }
    if (options?.method === 'PUT') return save;
    return ok(settings);
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);

describe('Settings outlet type (set by the provider)', () => {
  it('shows the outlet type the platform set', async () => {
    mockApi();
    renderPage();
    expect(await screen.findByText('Outlet type: Cafe (set by your provider)')).toBeInTheDocument();
  });

  it('has no quick setup buttons and no kitchen screen or simple counter switch', async () => {
    mockApi();
    renderPage();
    expect(await screen.findByLabelText('Dine-in orders')).toBeChecked();
    expect(screen.queryByText('Quick setup')).not.toBeInTheDocument();
    for (const name of ['Restaurant with tables', 'Cafe', 'Takeaway counter', 'Bakery / sweet shop', 'Dairy shop']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByLabelText('Use the kitchen screen')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Simple counter/)).not.toBeInTheDocument();
  });

  it('sends the stored kitchen screen and simple counter values back unchanged', async () => {
    const calls = mockApi({ settings: { ...CAFE, kitchenScreenEnabled: false, simpleCounter: true } });
    renderPage();
    fireEvent.change(await screen.findByLabelText('First token of the day'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const body = JSON.parse(calls.find((c) => c.options?.method === 'PUT').options.body);
    expect(body.kitchenScreenEnabled).toBe(false);
    expect(body.simpleCounter).toBe(true);
    expect(body.firstToken).toBe(5);
  });

  it('shows the server message when the provider controls a setting', async () => {
    mockApi({ save: { ok: false, status: 403, json: async () => ({ message: 'The kitchen screen is set by your provider. Ask them to change it.' }) } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The kitchen screen is set by your provider. Ask them to change it.');
    expect(screen.queryByText('Settings saved.')).not.toBeInTheDocument();
  });

  it('still works when the outlet type cannot be read', async () => {
    mockApi({ type: { ok: false, status: 500, json: async () => ({}) } });
    renderPage();
    expect(await screen.findByText('Outlet type: not known (set by your provider)')).toBeInTheDocument();
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Kolkata');
  });

  it('still works when the outlet type request fails', async () => {
    mockApi({ type: new Error('offline') });
    renderPage();
    expect(await screen.findByLabelText('Time zone')).toHaveValue('Asia/Kolkata');
    expect(screen.getByText('Outlet type: not known (set by your provider)')).toBeInTheDocument();
  });
});
