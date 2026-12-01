// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SettingsPage from './SettingsPage';

const BASE_SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'DineIn',
  takeawayNeedsName: true, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
  quickAmountsKg: [5, 150], quickAmountsLitre: null,
};

function mockApi(initial = BASE_SETTINGS, saveHandler = null) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'dairy', name: 'Dairy' }) };
    if (options?.method === 'PUT') {
      const sent = JSON.parse(options.body);
      if (saveHandler) return saveHandler(sent);
      return { ok: true, status: 200, json: async () => sent };
    }
    return { ok: true, status: 200, json: async () => initial };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WT3 Settings quick amounts', () => {
  it('loads formatted quick amounts and saves sorted numbers or empty null', async () => {
    const calls = mockApi();
    renderPage();

    const kgInput = await screen.findByLabelText('Quick amounts for kg (grams)', {}, { timeout: 5000 });
    const litreInput = screen.getByLabelText('Quick amounts for litre (ml)');
    expect(kgInput).toHaveValue('5, 150');
    expect(litreInput).toHaveValue('');

    fireEvent.change(kgInput, { target: { value: '500, 10, 250' } });
    fireEvent.change(litreInput, { target: { value: '750, 250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    await waitFor(() => expect(calls.some((c) => c.options?.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.options?.method === 'PUT');
    const body = JSON.parse(put.options.body);
    expect(body.quickAmountsKg).toEqual([10, 250, 500]);
    expect(body.quickAmountsLitre).toEqual([250, 750]);

    expect(await screen.findByLabelText('Quick amounts for kg (grams)')).toHaveValue('10, 250, 500');
  });

  it('refuses text, out-of-range numbers, duplicates and more than 8 amounts before calling the server', async () => {
    const calls = mockApi();
    renderPage();
    const kgInput = await screen.findByLabelText('Quick amounts for kg (grams)', {}, { timeout: 5000 });

    const cases = [
      ['5, abc', 'Enter whole numbers between 1 and 100000, separated by commas.'],
      ['0, 100', 'Each amount must be a whole number from 1 to 100000.'],
      ['100, 100', 'Quick amounts must not contain duplicates.'],
      ['1, 2, 3, 4, 5, 6, 7, 8, 9', 'At most 8 quick amounts are allowed.'],
    ];

    for (const [value, message] of cases) {
      fireEvent.change(kgInput, { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
      expect(await screen.findByText(message)).toBeInTheDocument();
    }

    expect(calls.some((c) => c.options?.method === 'PUT')).toBe(false);
  });
});
