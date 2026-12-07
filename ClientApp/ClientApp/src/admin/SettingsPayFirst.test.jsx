// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SettingsPage from './SettingsPage';

const BASE = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: false, payFirst: true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderPage = () => render(<I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);

describe('Settings PayFirst checkbox', () => {
  it('shows pay-first checkbox with help text, loads checked state, and saves changes', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'takeaway-counter', name: 'Takeaway counter' }) };
      if (options?.method === 'PUT') return { ok: true, status: 200, json: async () => ({ ...BASE, payFirst: false }) };
      return { ok: true, status: 200, json: async () => BASE };
    }));

    renderPage();
    const box = await screen.findByLabelText('Open the bill right after Place order (pay first)', {}, { timeout: 5000 });
    expect(box).toBeChecked();
    expect(screen.getByText('For token counters: the customer pays before the food is made.')).toBeInTheDocument();

    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(JSON.parse(put.options.body).payFirst).toBe(false);
  });

  it('hides the pay-first checkbox for simple counter businesses', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'dairy', name: 'Dairy' }) };
      return { ok: true, status: 200, json: async () => ({ ...BASE, simpleCounter: true, payFirst: false }) };
    }));

    renderPage();
    expect(await screen.findByLabelText('Dine-in orders', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Open the bill right after Place order (pay first)')).not.toBeInTheDocument();
  });
});
