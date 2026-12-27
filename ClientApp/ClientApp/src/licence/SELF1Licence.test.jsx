// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { clearAbout } from '../about/about';
import LicencePage from '../admin/LicencePage';
import ShopLicencesPage from '../admin/ShopLicencesPage';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();
const MISSING = { state: 'Missing', locked: true, required: true, message: 'This PC has no licence yet. Open Admin → Licence and start the free trial.' };
const TRIAL = { state: 'Active', locked: false, required: true, customer: 'Maruti Mart', plan: 'trial', paidUntil: inDays(30), leaseUntil: inDays(30), message: 'Licence active.' };
const YEAR = { ...TRIAL, plan: 'yearly', paidUntil: inDays(395) };
const OFFER = { amount: 5000, tier: 'full', paidUntil: inDays(30), upiReady: true, link: 'upi://pay?pa=vyom@bank', note: 'PC3 yearly', payee: 'Vyom Solutions', qr: '<svg xmlns="http://www.w3.org/2000/svg"/>', waiting: null };
const reply = (status, body) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body });
let calls;
let server;

beforeEach(() => {
  clearAbout();
  calls = [];
  server = { '/api/licence/status': reply(200, TRIAL), '/api/licence/buy': reply(200, OFFER), '/api/about': reply(200, { phone: '7984106327', whatsApp: '7984106327' }) };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push([init?.method ?? 'GET', url, init?.body ? JSON.parse(init.body) : null]);
    return server[url] ?? reply(404, null);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = (page) => render(<I18nProvider initialLang="en"><ToastProvider>{page}</ToastProvider></I18nProvider>);
const asked = (url) => calls.filter((c) => c[1] === url).length;

describe('SELF1 the licence page of a shop PC', () => {
  it('starts the free trial with a mobile number', async () => {
    server['/api/licence/status'] = reply(200, MISSING);
    server['/api/licence/start-trial'] = reply(400, { message: 'Enter a 10-digit mobile number.' });
    show(<LicencePage />);
    fireEvent.change(await screen.findByLabelText('Mobile number'), { target: { value: ' 98250 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start 30-day free trial' }));
    expect(await screen.findByText('Enter a 10-digit mobile number.')).toBeInTheDocument();
    // Nothing to buy before there is a licence.
    expect(screen.queryByRole('heading', { name: 'Pay for one year' })).toBeNull();
    server['/api/licence/start-trial'] = reply(200, TRIAL);
    fireEvent.click(screen.getByRole('button', { name: 'Start 30-day free trial' }));
    expect(await screen.findByText('Maruti Mart')).toBeInTheDocument();
    expect(calls).toContainEqual(['POST', '/api/licence/start-trial', { phone: '98250' }]);
    expect(screen.queryByRole('button', { name: 'Start 30-day free trial' })).toBeNull();
  });

  it('shows the price and the QR code only when asked for, and counts the year after a yes', async () => {
    server['/api/licence/paid'] = reply(200, YEAR);
    show(<LicencePage />);
    const buy = await screen.findByRole('button', { name: 'Buy 1 year' });
    expect(asked('/api/licence/buy')).toBe(0);
    fireEvent.click(buy);
    expect(await screen.findByText('₹5,000 a year')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'UPI QR code for ₹5,000' }).getAttribute('src')).toContain('data:image/svg+xml');
    fireEvent.click(screen.getByRole('button', { name: 'I have paid ₹5,000' }));
    expect(asked('/api/licence/paid')).toBe(0);
    server['/api/licence/buy'] = reply(200, { ...OFFER, waiting: { amount: 5000, claimedAt: new Date().toISOString() } });
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, I paid' }));
    expect(await screen.findByText(/^Thank you! Paid until/)).toBeInTheDocument();
    expect(await screen.findByText(/is being checked/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I have paid/ })).toBeNull();
    expect(screen.getByText('Yearly')).toBeInTheDocument();
  });

  it('shows the payment at once when the licence ended, and says what is wrong without internet (neg)', async () => {
    server['/api/licence/status'] = reply(200, { ...TRIAL, state: 'PaidUntilExpired', locked: true, paidUntil: inDays(-1) });
    server['/api/licence/buy'] = reply(400, { message: 'Could not reach the licence server. Check the internet connection.' });
    show(<LicencePage />);
    expect(await screen.findByText('Could not reach the licence server. Check the internet connection.')).toBeInTheDocument();
    server['/api/licence/buy'] = reply(200, { ...OFFER, upiReady: false, link: null, qr: null });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Online payment is not set up yet. Call 7984106327 to pay.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I have paid/ })).toBeNull();
  });

  it('explains help from far with a warning, and a stopped licence offers nothing to buy', async () => {
    server['/api/licence/status'] = reply(200, { ...TRIAL, state: 'Invalid', locked: true, message: 'The licence is not valid. Contact support.' });
    show(<LicencePage />);
    expect(await screen.findByText(/press Ctrl \+ Windows \+ Q/)).toBeInTheDocument();
    expect(screen.getByText(/We never ask for a password, a PIN or an OTP/)).toBeInTheDocument();
    expect((await screen.findByRole('link', { name: 'WhatsApp', hidden: true })).href).toContain('wa.me/917984106327?text=');
    expect(screen.queryByRole('heading', { name: 'Pay for one year' })).toBeNull();
  });
});

describe('SELF1 the licences of the platform owner', () => {
  const LICENCE = { id: 3, key: 'POS-A', customer: 'Maruti Mart', plan: 'yearly', state: 'Active', paidUntil: inDays(395), revoked: false, deviceBound: true, lastVersion: '3.2.8', createdAt: inDays(0), updateMode: 'auto',
    phone: '98250 12345', ownerName: 'Asha', email: 'asha@example.com', type: 'grocery', selfStarted: true, payment: { id: 9, amount: 5000, status: 'claimed', claimedAt: '2026-12-25T05:00:00Z' } };

  it('shows who started by itself, and asks before a payment is rejected', async () => {
    server['/api/platform/licences'] = reply(200, [LICENCE, { ...LICENCE, id: 4, customer: 'Old shop', phone: null, ownerName: null, email: null, type: null, selfStarted: false, payment: null }]);
    server['/api/platform/licences/3/payments/9/reject'] = reply(200, LICENCE);
    show(<ShopLicencesPage />);
    const row = within((await screen.findByText('Maruti Mart')).closest('tr'));
    expect(row.getByText('Started by itself')).toBeInTheDocument();
    expect(row.getByRole('link', { name: '98250 12345' }).href).toBe('https://wa.me/919825012345');
    expect(row.getByText(/₹5,000 on .*: is it in your bank\?/)).toBeInTheDocument();
    const old = within(screen.getByText('Old shop').closest('tr'));
    expect(old.queryByText('Started by itself')).toBeNull();
    expect(old.queryByRole('button', { name: 'Reject' })).toBeNull();

    fireEvent.click(row.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('No money from Maruti Mart?')).toBeInTheDocument();
    expect(asked('/api/platform/licences/3/payments/9/reject')).toBe(0);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(asked('/api/platform/licences/3/payments/9/reject')).toBe(1));

    // Found by the mobile number too.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '98250' } });
    await waitFor(() => expect(screen.queryByText('Old shop')).toBeNull());
  });

  it('keeps the year when the money came', async () => {
    server['/api/platform/licences'] = reply(200, [LICENCE]);
    server['/api/platform/licences/3/payments/9/confirm'] = reply(400, { message: 'This payment is decided already.' });
    show(<ShopLicencesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'It came' }));
    expect(await screen.findByText('This payment is decided already.')).toBeInTheDocument();
    expect(calls).toContainEqual(['POST', '/api/platform/licences/3/payments/9/confirm', null]);
  });
});
