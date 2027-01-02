// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import PricingPage from './PricingPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mock = (plans, about) => vi.stubGlobal('fetch', vi.fn(async (url) => {
  const body = url === '/api/signup/plans' ? plans : url === '/api/about' ? about : null;
  return body ? { ok: true, status: 200, json: async () => body } : { ok: false, status: 404, json: async () => null };
}));

const show = () => render(<MemoryRouter><I18nProvider><PricingPage /></I18nProvider></MemoryRouter>);

// SUB1 (on purpose): two price tiers instead of one price. PRICE1 (on purpose): shops 300 / 3,000.
const PLANS = {
  trialDays: 30, signupOpen: true, monthly: 500, yearly: 5000,
  tiers: [{ key: 'full', monthly: 500, yearly: 5000 }, { key: 'shop', monthly: 300, yearly: 3000 }],
};

describe('Pricing page', () => {
  it('shows the full restaurant and shop prices, the yearly savings and the trial button', async () => {
    mock(PLANS, { whatsApp: '98250 12345', phone: '+91 98250 12345' });
    show();
    expect(await screen.findByText('₹500 a month')).toBeInTheDocument();
    expect(screen.getByText('or ₹5,000 a year')).toBeInTheDocument();
    expect(screen.getByText('₹300 a month')).toBeInTheDocument();
    expect(screen.getByText('or ₹3,000 a year')).toBeInTheDocument();
    expect(screen.queryByText('₹200 a month')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Full restaurant' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Shops and counters' })).toBeInTheDocument();
    expect(screen.getByText(/Save ₹1,000/)).toBeInTheDocument();
    expect(screen.getByText(/Save ₹600/)).toBeInTheDocument();
    expect(screen.queryByText('₹1,000 a month')).not.toBeInTheDocument();
    expect(screen.getByText(/30 days free trial/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start free trial' })).toHaveAttribute('href', '/signup');
    expect(await screen.findByRole('link', { name: 'Ask for a demo on WhatsApp' })).toHaveAttribute('href', expect.stringContaining('https://wa.me/919825012345?text='));
    expect(screen.getByRole('link', { name: 'Ask for a demo on WhatsApp' })).toHaveAttribute('href', expect.stringContaining(encodeURIComponent('Hello, I would like a demo of AllInOne POS.')));
    expect(screen.getByRole('link', { name: 'Call +91 98250 12345' })).toHaveAttribute('href', 'tel:+919825012345');
  });

  it('hides the trial and WhatsApp buttons when signup is closed and no WhatsApp number is set', async () => {
    mock({ ...PLANS, signupOpen: false }, { whatsApp: null, phone: null });
    show();
    expect(await screen.findByText('₹500 a month')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Start free trial' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ask for a demo on WhatsApp' })).not.toBeInTheDocument();
  });

  // PRICE2 (owner, 24 Dec 2026)
  it('shows the shop PC by the year with the setup once, and says what it can not do', async () => {
    mock({ ...PLANS, shopPcSetup: 1500 }, null);
    show();
    const card = await screen.findByTestId('price-shop-pc');
    expect(card).toHaveTextContent('Full restaurant: ₹5,000 a year');
    expect(card).toHaveTextContent('Shops and counters: ₹3,000 a year');
    expect(card).toHaveTextContent('We come to your shop and set it up, once: ₹1,500');
    expect(card).toHaveTextContent('not from home');
    expect(card).not.toHaveTextContent('a month');
    expect(screen.queryByText(/Ask us about the shop-PC edition/)).not.toBeInTheDocument();
  });

  it('leaves the setup line out when it is free, and keeps the old sentence without prices', async () => {
    mock({ ...PLANS, shopPcSetup: 0 }, null);
    show();
    expect(await screen.findByTestId('price-shop-pc')).not.toHaveTextContent('We come to your shop');
    cleanup();
    mock(null, null);
    show();
    expect(await screen.findByText(/Ask us about the shop-PC edition/)).toBeInTheDocument();
    expect(screen.queryByTestId('price-shop-pc')).not.toBeInTheDocument();
  });

  it('shows no price cards when the prices cannot be loaded', async () => {
    mock(null, null);
    show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Simple pricing, no hidden charges' })).toBeInTheDocument();
    expect(screen.queryByText(/ a month$/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Full restaurant' })).not.toBeInTheDocument();
  });
});
