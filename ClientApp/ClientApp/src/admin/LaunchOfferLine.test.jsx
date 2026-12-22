// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import LaunchOfferLine from './LaunchOfferLine';
import PlatformPage from './PlatformPage';

const STATUS = {
  places: 10, taken: 2, left: 8, monthly: 300, yearly: 3600,
  businesses: [
    { id: 4, name: 'Shree Tea Stall', until: '2027-12-14', running: true, paid: true },
    { id: 9, name: 'Old Cafe', until: '2026-01-01', running: false, paid: false },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const stub = (answer) => vi.stubGlobal('fetch', vi.fn(async (url) => {
  if (url === '/api/platform/launch-offer') return answer;
  return { ok: true, status: 200, json: async () => [] };
}));

describe('LCH1b launch offer line on /platform', () => {
  it('shows places taken and who has the offer', async () => {
    stub({ ok: true, status: 200, json: async () => STATUS });
    render(<I18nProvider><LaunchOfferLine /></I18nProvider>);
    expect(await screen.findByText('2 of 10 paid, 8 places left.', { exact: false }, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Who has it'));
    expect(screen.getByText('Shree Tea Stall, until 14 Dec 2027 · Paid')).toBeInTheDocument();
    expect(screen.getByText('Old Cafe, ended 1 Jan 2026 · Not paid yet')).toBeInTheDocument();
  });

  it('shows nothing when the server refuses, answers something else, or the offer is closed and unused', async () => {
    stub({ ok: false, status: 403, json: async () => null });
    const { container } = render(<I18nProvider><LaunchOfferLine /></I18nProvider>);
    await new Promise((r) => setTimeout(r, 50));
    expect(container).toBeEmptyDOMElement();
    cleanup();

    stub({ ok: true, status: 200, json: async () => [] });
    const other = render(<I18nProvider><LaunchOfferLine /></I18nProvider>);
    await new Promise((r) => setTimeout(r, 50));
    expect(other.container).toBeEmptyDOMElement();
    cleanup();

    stub({ ok: true, status: 200, json: async () => ({ ...STATUS, places: 0, taken: 0, left: 0, businesses: [] }) });
    const closed = render(<I18nProvider><LaunchOfferLine /></I18nProvider>);
    await new Promise((r) => setTimeout(r, 50));
    expect(closed.container).toBeEmptyDOMElement();
  });

  it('is on the platform page', async () => {
    stub({ ok: true, status: 200, json: async () => STATUS });
    render(<I18nProvider><ToastProvider><PlatformPage /></ToastProvider></I18nProvider>);
    expect(await screen.findByRole('region', { name: 'Launch offer' }, { timeout: 5000 })).toBeInTheDocument();
  });
});
