// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { clearAbout } from '../about/about';
import SubscriptionPage from './SubscriptionPage';

const SUB = {
  plan: 'trial', paidUntil: '2099-01-10', state: 'trial', daysLeft: 20, graceDays: 10, monthly: 300, yearly: 3600, tier: 'full',
  stopsOn: '2099-01-20', upiReady: true, upiName: 'Vyom Solutions', pendingClaim: null,
  launchOfferUntil: '2100-01-10', regularMonthly: 500, regularYearly: 5000,
};

function mockApi(sub) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/about') return { ok: true, status: 200, json: async () => ({}) };
    if (url.startsWith('/api/subscription/pay-link')) {
      const amount = url.includes('yearly') ? sub.yearly : sub.monthly;
      return { ok: true, status: 200, json: async () => ({ link: `upi://pay?pa=vyom@okaxis&am=${amount}.00`, amount, note: 'AIO2 monthly' }) };
    }
    if (url === '/api/subscription') return { ok: true, status: 200, json: async () => sub };
    return { ok: false, status: 404, json: async () => null };
  }));
}

const show = () => render(<MemoryRouter><I18nProvider><ToastProvider><SubscriptionPage /></ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  clearAbout();
  vi.unstubAllGlobals();
});

describe('LCH1b launch offer on the subscription page', () => {
  it('pays the offer price and says until when and what comes after', async () => {
    mockApi(SUB);
    show();
    const line = await screen.findByTestId('launch-offer', {}, { timeout: 5000 });
    expect(line).toHaveTextContent('10 Jan 2100');
    expect(line).toHaveTextContent('₹500 a month');
    expect(line).toHaveTextContent('₹5,000 a year');
    expect(screen.getByRole('button', { name: 'I have paid ₹300' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /₹300/ })).toBeInTheDocument();
  });

  it('SIGN1b says the first payment keeps the price until the business has paid, and not after', async () => {
    mockApi({ ...SUB, launchOfferKept: false });
    show();
    expect(await screen.findByTestId('launch-offer', {}, { timeout: 5000 })).toHaveTextContent('Your first payment keeps this price for you.');
    cleanup();
    mockApi({ ...SUB, launchOfferKept: true });
    show();
    expect(await screen.findByTestId('launch-offer', {}, { timeout: 5000 })).not.toHaveTextContent('first payment');
  });

  it('says the offer ended once its last day is past', async () => {
    mockApi({ ...SUB, launchOfferUntil: '2020-03-01', monthly: 500, yearly: 5000 });
    show();
    const line = await screen.findByTestId('launch-offer', {}, { timeout: 5000 });
    expect(line).toHaveTextContent('ended on 1 Mar 2020');
    expect(within(line).queryByText(/a month/)).toBeNull();
  });

  it('shows no offer line for a business without the offer', async () => {
    mockApi({ ...SUB, launchOfferUntil: null, regularMonthly: 500, regularYearly: 5000, monthly: 500, yearly: 5000 });
    show();
    expect(await screen.findByRole('button', { name: 'I have paid ₹500' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId('launch-offer')).toBeNull();
  });
});
