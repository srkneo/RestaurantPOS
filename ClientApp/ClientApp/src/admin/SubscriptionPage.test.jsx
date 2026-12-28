// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { clearAbout } from '../about/about';
import SubscriptionPage from './SubscriptionPage';

const BASE_SUB = {
  plan: 'trial',
  paidUntil: '2026-12-20',
  state: 'trial',
  daysLeft: 16,
  graceDays: 10,
  monthly: 500,
  yearly: 5000,
  tier: 'full',
  stopsOn: '2026-12-31',
  upiReady: true,
  upiName: 'Vyom Solutions',
  pendingClaim: null,
};

function mockApi(sub = BASE_SUB, { claimResponse = { plan: 'monthly', amount: 500, paidUntil: '2027-01-20', state: 'active' }, about = { phone: '+91 79841 06327' } } = {}) {
  const calls = [];
  let currentSub = sub;
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : null });
    if (url === '/api/about') return { ok: true, status: 200, json: async () => about };
    if (url.startsWith('/api/subscription/pay-link')) {
      const plan = url.includes('yearly') ? 'yearly' : 'monthly';
      const amount = plan === 'yearly' ? currentSub.yearly : currentSub.monthly;
      return { ok: true, status: 200, json: async () => ({ link: `upi://pay?pa=vyom@okaxis&am=${amount}.00`, amount, note: `AIO2 ${plan}` }) };
    }
    if (url === '/api/subscription/claim' && method === 'POST') {
      currentSub = { ...currentSub, plan: claimResponse.plan, paidUntil: claimResponse.paidUntil, state: claimResponse.state, pendingClaim: { plan: claimResponse.plan, amount: claimResponse.amount, claimedAt: '2026-12-04T10:00:00Z' } };
      return { ok: true, status: 200, json: async () => claimResponse };
    }
    if (url === '/api/subscription') return { ok: true, status: 200, json: async () => currentSub };
    return { ok: false, status: 404, json: async () => null };
  }));
  return calls;
}

const renderPage = () => render(
  <MemoryRouter>
    <I18nProvider>
      <ToastProvider>
        <SubscriptionPage />
      </ToastProvider>
    </I18nProvider>
  </MemoryRouter>,
);

afterEach(() => {
  cleanup();
  clearAbout();
  vi.unstubAllGlobals();
});

describe('SubscriptionPage', () => {
  // OWNPRICE1
  it('offers 3 months and says that the price was agreed, without the words of the launch offer', async () => {
    const calls = mockApi({ ...BASE_SUB, monthly: 400, quarterly: 1100, yearly: 4200, ownPrice: true, launchOfferUntil: '2099-01-01' });
    renderPage();
    expect(await screen.findByText('This price was agreed for your business.')).toBeInTheDocument();
    expect(screen.queryByTestId('launch-offer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '3 months — ₹1,100' }));
    expect(screen.getByRole('img', { name: 'UPI QR code for ₹1,100' })).toHaveAttribute('src', '/api/subscription/pay-qr.svg?plan=quarterly');
    fireEvent.click(screen.getByRole('button', { name: /I have paid/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Yes/ }));
    expect(await screen.findByText(/pending|checked/i)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ plan: 'quarterly' });
  });

  it('has no 3 months at the normal price (neg)', async () => {
    mockApi();
    renderPage();
    expect(await screen.findByRole('button', { name: /Yearly/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /3 months/ })).toBeNull();
    expect(screen.queryByText('This price was agreed for your business.')).toBeNull();
  });

  it('shows monthly QR, switches to yearly QR and amount, and submits claim after confirmation', async () => {
    const calls = mockApi();
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Subscription and payment' }, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'UPI QR code for ₹500' }, { timeout: 5000 })).toHaveAttribute('src', '/api/subscription/pay-qr.svg?plan=monthly');
    expect(await screen.findByRole('link', { name: 'Pay with UPI app' })).toHaveAttribute('href', expect.stringContaining('am=500.00'));

    fireEvent.click(screen.getByRole('button', { name: /Yearly/ }));
    expect(screen.getByRole('img', { name: 'UPI QR code for ₹5,000' })).toHaveAttribute('src', '/api/subscription/pay-qr.svg?plan=yearly');
    expect(await screen.findByRole('link', { name: 'Pay with UPI app' })).toHaveAttribute('href', expect.stringContaining('am=5000.00'));
    expect(screen.getByRole('button', { name: 'I have paid ₹5,000' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Monthly/ }));
    fireEvent.click(screen.getByRole('button', { name: 'I have paid ₹500' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Did you pay ₹500 to Vyom Solutions?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, I paid' }));

    expect(await screen.findByText(/Thank you! Paid until/)).toBeInTheDocument();
    const claimCall = calls.find((c) => c.url === '/api/subscription/claim' && c.method === 'POST');
    expect(claimCall.body).toEqual({ plan: 'monthly' });
    expect(screen.getByRole('button', { name: 'I have paid ₹500' })).toBeDisabled();
  });

  it('disables I have paid when a claim is pending and hides stopsOn when autoSuspend is off', async () => {
    mockApi({
      ...BASE_SUB,
      stopsOn: null,
      pendingClaim: { plan: 'monthly', amount: 500, claimedAt: '2026-12-04T10:00:00Z' },
    });
    renderPage();

    expect(await screen.findByText(/Your payment of ₹500 on/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I have paid ₹500' })).toBeDisabled();
    expect(screen.queryByText(/New orders stop on/)).not.toBeInTheDocument();
  });

  it('shows support phone message when UPI is not set up', async () => {
    mockApi({ ...BASE_SUB, upiReady: false, upiName: null });
    renderPage();

    expect(await screen.findByText('Online payment is not set up yet. Call +91 79841 06327 to pay.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I have paid/ })).not.toBeInTheDocument();
  });
});
