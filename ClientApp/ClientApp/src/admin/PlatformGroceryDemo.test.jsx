// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PlatformPage from './PlatformPage';

// P6-06b (Mahesh, 15 Dec 2026): demo data for a grocery store is the starter products at sample prices.
const TENANTS = [
  { id: 2, name: 'Anand Thali House', isActive: true, createdAt: '2026-11-14T00:00:00Z', outletCount: 1, staffCount: 1, lastOrderAt: null, outletType: 'restaurant' },
  { id: 5, name: 'Shree Kirana', isActive: true, createdAt: '2026-12-15T00:00:00Z', outletCount: 1, staffCount: 1, lastOrderAt: null, outletType: 'grocery' },
];

function mockApi(write = { ok: true, status: 200, json: async () => ({ categories: 15, items: 269, orders: 0 }) }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return write;
    if (url === '/api/platform/outlet-types') return { ok: true, json: async () => ({ types: [], capabilities: [] }) };
    return { ok: true, json: async () => TENANTS };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider initialLang="en"><ToastProvider><PlatformPage /></ToastProvider></I18nProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Grocery demo data on the platform page', () => {
  it('fills a grocery store with the starter products after asking', async () => {
    const calls = mockApi();
    renderPage();
    const row = (await screen.findByText('Shree Kirana', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Demo data' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Adds about 270 common grocery products with Gujarati names');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Demo data' }));

    expect(await screen.findByText('Demo data added to Shree Kirana.')).toBeInTheDocument();
    expect(calls.find((c) => c.options?.method === 'POST').url).toBe('/api/platform/tenants/5/grocery-demo');
  });

  it('keeps the menu demo for a restaurant', async () => {
    const calls = mockApi();
    renderPage();
    const row = (await screen.findByText('Anand Thali House', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Demo data' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Adds a sample Gujarati menu');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Demo data' }));
    await screen.findByText('Demo data added to Anand Thali House.');
    expect(calls.find((c) => c.options?.method === 'POST').url).toBe('/api/platform/tenants/2/demo');
  });

  it("shows the server's reason when the store is not empty (negative)", async () => {
    mockApi({ ok: false, status: 409, json: async () => ({ message: 'This store already has products or bills. Demo data is only for an empty store.' }) });
    renderPage();
    const row = (await screen.findByText('Shree Kirana', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Demo data' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Demo data' }));
    expect(await screen.findByText('This store already has products or bills. Demo data is only for an empty store.')).toBeInTheDocument();
  });
});
