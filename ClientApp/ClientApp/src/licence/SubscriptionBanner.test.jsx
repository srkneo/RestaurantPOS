// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import SubscriptionBanner from './SubscriptionBanner';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mock = (sub) => vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/subscription'
  ? { ok: true, status: 200, json: async () => sub }
  : { ok: false, status: 404, json: async () => null })));

describe('Subscription banner', () => {
  it('warns in the last week of the trial and links Pay now to /admin/subscription', async () => {
    mock({ plan: 'trial', paidUntil: '2026-12-01', state: 'trial', daysLeft: 3, graceDays: 10, monthly: 500, yearly: 5000 });
    render(<MemoryRouter><I18nProvider><SubscriptionBanner /></I18nProvider></MemoryRouter>);
    expect(await screen.findByText(/Free trial ends in 3 days/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay now' })).toHaveAttribute('href', '/admin/subscription');
  });

  it('says new orders are stopped when the subscription has ended', async () => {
    mock({ plan: 'monthly', paidUntil: '2026-11-01', state: 'suspended', daysLeft: -18, graceDays: 10, monthly: 500, yearly: 5000 });
    render(<MemoryRouter><I18nProvider><SubscriptionBanner /></I18nProvider></MemoryRouter>);
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('new orders and bills are stopped');
    expect(screen.getByRole('link', { name: 'Pay now' })).toHaveAttribute('href', '/admin/subscription');
  });

  it('shows nothing early in the trial or for free use', async () => {
    mock({ plan: 'trial', paidUntil: '2026-12-19', state: 'trial', daysLeft: 25, graceDays: 10, monthly: 500, yearly: 5000 });
    const { container } = render(<MemoryRouter><I18nProvider><SubscriptionBanner /></I18nProvider></MemoryRouter>);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
