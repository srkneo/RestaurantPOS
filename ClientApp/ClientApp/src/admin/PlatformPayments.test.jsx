// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PlatformPage from './PlatformPage';

const TENANTS = [
  { id: 7, name: 'Kesar Dairy', isActive: true, createdAt: '2026-11-29T00:00:00Z', outletCount: 1, staffCount: 2, lastOrderAt: null, outletType: 'dairy', plan: 'monthly', paidUntil: '2026-12-20', state: 'active', graceDays: null, autoSuspend: true, priceTier: null, tier: 'shop' },
];

const PAYMENTS = [
  { id: 21, plan: 'monthly', amount: 200, reference: 'AIO7 monthly', periodFrom: '2026-12-21', periodTo: '2027-01-20', recordedAt: '2026-12-04T10:00:00Z', recordedBy: 'owner@dairy.local', status: 'claimed', claimedAt: '2026-12-04T10:00:00Z', decidedAt: null },
  { id: 20, plan: 'monthly', amount: 200, reference: 'UPI 1', periodFrom: '2026-11-21', periodTo: '2026-12-20', recordedAt: '2026-11-21T10:00:00Z', recordedBy: 'platform@pos.local', status: 'confirmed', claimedAt: null, decidedAt: '2026-11-21T10:00:00Z' },
];

const PLANS = { trialDays: 30, signupOpen: true, monthly: 500, yearly: 5000, tiers: [{ key: 'full', monthly: 500, yearly: 5000 }, { key: 'shop', monthly: 200, yearly: 2000 }] };

function mockApi(payments = PAYMENTS) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : null });
    if (url === '/api/signup/plans') return { ok: true, status: 200, json: async () => PLANS };
    if (url === '/api/platform/tenants/7/payments' && method === 'GET') return { ok: true, status: 200, json: async () => payments };
    if (url.endsWith('/confirm') && method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 21, status: 'confirmed' }) };
    if (url.endsWith('/reject') && method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 21, status: 'rejected', paidUntil: '2026-11-20', state: 'suspended' }) };
    if (url === '/api/platform/tenants/7/subscription' && method === 'PUT') return { ok: true, status: 200, json: async () => ({ plan: 'monthly', paidUntil: '2026-12-20', graceDays: 15, autoSuspend: false, priceTier: 'full', tier: 'full' }) };
    if (url === '/api/platform/tenants') return { ok: true, status: 200, json: async () => TENANTS };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><PlatformPage /></ToastProvider></I18nProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PlatformPage payments and subscription dialogs (SUB1c)', () => {
  it('shows claimed/confirmed status chips and rejects a claimed payment after confirmation', async () => {
    const calls = mockApi();
    renderPage();

    const row = (await screen.findByText('Kesar Dairy', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'More' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Payment' }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Claimed', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(within(dialog).getByText('Confirmed')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Reject' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    const confirmDialog = await screen.findByRole('dialog');
    expect(within(confirmDialog).getByText('Reject payment of ₹200 for Kesar Dairy? The previous paid-until date will return.')).toBeInTheDocument();
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Reject payment' }));

    expect(await screen.findByText(/Payment rejected\./)).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/platform/tenants/7/payments/21/reject' && c.method === 'POST')).toBe(true);
  });

  it('edits grace days, never stop automatically, and price tier in the subscription dialog', async () => {
    const calls = mockApi();
    renderPage();

    const row = (await screen.findByText('Kesar Dairy', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'More' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Subscription' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Grace days (empty = default)'), { target: { value: '15' } });
    fireEvent.click(within(dialog).getByLabelText('Never stop automatically'));
    fireEvent.change(within(dialog).getByLabelText('Price tier'), { target: { value: 'full' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save subscription' }));

    expect(await screen.findByText('Subscription settings for Kesar Dairy saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.url === '/api/platform/tenants/7/subscription' && c.method === 'PUT');
    expect(put.body).toEqual({
      plan: 'monthly',
      paidUntil: '2026-12-20',
      graceDays: 15,
      autoSuspend: false,
      priceTier: 'full',
    });
  });
});
