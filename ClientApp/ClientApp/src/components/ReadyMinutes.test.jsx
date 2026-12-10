// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import KitchenDisplay from './KitchenDisplay';
import TokenDisplay from './TokenDisplay';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// KDSR2: the owner's "Show ready tokens for (minutes)" decides how long a ready token stays on both screens.
const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
const ready = (id, token, readyMinutesAgo) => ({
  id, tokenNumber: token, orderType: 'Takeaway', customerName: 'Asha', status: 'Ready', version: 2,
  createdAt: minutesAgo(readyMinutesAgo + 5), readyAt: minutesAgo(readyMinutesAgo), items: [],
});

function stub(orders, settings) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/orders' || String(url).startsWith('/api/tokens')) return { ok: true, json: async () => orders };
    if (url === '/api/store/settings') return settings ? { ok: true, json: async () => settings } : { ok: false, json: async () => ({}) };
    return { ok: false, json: async () => ({}) };
  }));
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('KDSR2 ready token minutes', () => {
  it('kitchen: 30 minutes keeps a token ready 20 minutes ago; without the setting 15 minutes hides it', async () => {
    stub([ready(1, 1, 20), ready(2, 2, 40)], { readyTokenMinutes: 30 });
    render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);
    const strip = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    expect(await within(strip).findByText('Token 1')).toBeInTheDocument();
    expect(within(strip).queryByText('Token 2')).not.toBeInTheDocument();
    cleanup();
    stub([ready(1, 1, 20), ready(3, 3, 5)], null);
    render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);
    const strip2 = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    expect(within(strip2).getByText('Token 3')).toBeInTheDocument();
    expect(within(strip2).queryByText('Token 1')).not.toBeInTheDocument();
  });

  it('token screen: 5 minutes hides a token ready 10 minutes ago', async () => {
    stub([ready(1, 7, 10), ready(2, 8, 2)], { readyTokenMinutes: 5, tokenSound: 'off' });
    render(<MemoryRouter><I18nProvider><TokenDisplay /></I18nProvider></MemoryRouter>);
    expect(await screen.findByText('8', {}, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('7')).not.toBeInTheDocument());
  });
});
