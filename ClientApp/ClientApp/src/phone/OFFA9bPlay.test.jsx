// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PhoneLicencePage from './PhoneLicencePage.jsx';

const DAY = 86400000;
const later = (days) => new Date(Date.now() + days * DAY).toISOString();
const PLAY = { on: true, package: 'in.vyompos.offline', product: 'offline_pos', monthly: 'monthly', yearly: 'year-1', state: null, plan: null, until: null, renews: false };
const TRIAL = { state: 'trial', plan: 'trial', locked: false, daysLeft: 12, lockDays: null, paidUntil: later(12), offers: [], waiting: null, rejected: false, checkedAt: null, refusal: null, play: PLAY };
const OFFERS = [{ plan: 'monthly', price: '₹120.00', micros: 120000000 }, { plan: 'year-1', price: '₹1,200.00', micros: 1200000000 }];

describe('OFFA9b the page Licence in an app from the Play Store', () => {
  let now;
  beforeEach(() => {
    now = TRIAL;
    window.AioPhone = { about: () => '{"play":true}' };
    window.AioPlay = { ask: vi.fn(), buy: vi.fn(), manage: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(now))));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.AioPhone; delete window.AioPlay; });
  const show = async (lang = 'en') => {
    render(<I18nProvider initialLang={lang}><ToastProvider><MemoryRouter><PhoneLicencePage /></MemoryRouter></ToastProvider></I18nProvider>);
    await vi.waitFor(() => expect(window.AioPlay.ask).toHaveBeenCalled());
  };
  const google = (detail) => act(() => { window.dispatchEvent(new CustomEvent('phone-play', { detail })); });
  const buttons = () => screen.getAllByRole('button').map((b) => b.textContent);

  it('shows the prices of Google and opens its payment window, without a word about UPI', async () => {
    await show();
    expect(window.AioPlay.ask).toHaveBeenCalledWith('offline_pos');
    expect(screen.getByText('Asking Google Play for the prices…')).toBeInTheDocument();
    google({ what: 'known', offers: OFFERS, paid: [] });
    expect(buttons()).toEqual(['₹1,200.00 every year', '₹120.00 every month', 'Check now']);
    expect(document.body.textContent).toContain('It renews by itself; you can stop it in Google Play at any time.');
    fireEvent.click(screen.getByRole('button', { name: '₹120.00 every month' }));
    expect(window.AioPlay.buy).toHaveBeenCalledWith('offline_pos', 'monthly');
    expect(screen.getByRole('button', { name: '₹120.00 every month' })).toBeDisabled();
    google({ what: 'cancelled', code: 1 });
    expect(screen.getByRole('button', { name: '₹120.00 every month' })).toBeEnabled();
    google({ what: 'paid', until: '2027-02-10T06:00:00Z' });
    expect(screen.getByText('Thank you! Paid until 10 Feb 2027.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/UPI|bank/);
  });

  it('a month that runs can go on to a year; a stopped or failed payment is put right in Google Play', async () => {
    now = { ...TRIAL, state: 'active', plan: 'monthly', paidUntil: '2027-02-10T06:00:00Z', play: { ...PLAY, state: 'ACTIVE', plan: 'monthly', until: later(20), renews: true } };
    await show();
    google({ what: 'known', offers: OFFERS, paid: [] });
    expect(buttons()).toEqual(['₹1,200.00 every year', 'Open Google Play', 'Check now']);
    expect(screen.getByText(/It renews by itself on/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Google Play' }));
    expect(window.AioPlay.manage).toHaveBeenCalledWith('offline_pos');
    for (const [play, words] of [[{ state: 'CANCELED', plan: 'monthly', until: later(20), renews: false }, /You stopped the payment/], [{ state: 'ON_HOLD', plan: 'monthly', until: later(-2), renews: true }, /could not take the payment/]]) {
      cleanup();
      now = { ...now, play: { ...PLAY, ...play } };
      window.AioPlay.ask.mockClear();
      await show(); // eslint-disable-line no-await-in-loop
      google({ what: 'known', offers: OFFERS, paid: [] });
      expect(screen.getByText(words)).toBeInTheDocument();
      expect(buttons()).toEqual(['Open Google Play', 'Check now']);
    }
  });

  it('says what is wrong and that the payment is safe (negative)', async () => {
    await show();
    google({ what: 'problem', code: 3 });
    expect(screen.getByRole('alert')).toHaveTextContent('Google Play does not answer.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(window.AioPlay.ask).toHaveBeenCalledTimes(2);
    google({ what: 'pending', paid: [] });
    expect(screen.getByRole('alert')).toHaveTextContent('Google Play is waiting for your payment.');
    google({ what: 'later', message: null });
    expect(screen.getByRole('alert')).toHaveTextContent('Your payment is safe with Google Play.');
    google({ what: 'later', message: 'This payment belongs to another shop. Contact support.' });
    expect(screen.getByRole('alert')).toHaveTextContent('another shop');
    google({ what: 'known', offers: [], paid: [] });
    expect(buttons()).toEqual(['Try again', 'Check now']);
  });

  it('stays quiet while the owner has not switched it on, and in an app without the Play Store', async () => {
    now = { ...TRIAL, play: { ...PLAY, on: false } };
    render(<I18nProvider><ToastProvider><MemoryRouter><PhoneLicencePage /></MemoryRouter></ToastProvider></I18nProvider>);
    expect(await screen.findByText(/contact us/)).toBeInTheDocument();
    expect(window.AioPlay.ask).not.toHaveBeenCalled();
    cleanup();
    now = TRIAL;
    window.AioPhone = { about: () => '{"play":false}' };
    render(<I18nProvider><ToastProvider><MemoryRouter><PhoneLicencePage /></MemoryRouter></ToastProvider></I18nProvider>);
    expect(await screen.findByText(/prices come from the internet/)).toBeInTheDocument();
    expect(window.AioPlay.ask).not.toHaveBeenCalled();
  });
});
