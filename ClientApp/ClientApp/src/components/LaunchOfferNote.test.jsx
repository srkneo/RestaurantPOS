// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import LaunchOfferNote from './LaunchOfferNote';
import PricingPage from './PricingPage';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

const LAUNCH = { places: 10, taken: 3, left: 7, monthly: 300, yearly: 3600 };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (node) => render(<MemoryRouter><I18nProvider>{node}</I18nProvider></MemoryRouter>);

describe('LCH1b launch offer note', () => {
  it('shows the offer price and the places left', () => {
    show(<LaunchOfferNote launch={LAUNCH} />);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('Launch offer');
    expect(note).toHaveTextContent('first 10 businesses that start paying');
    expect(note).toHaveTextContent('₹300 a month');
    expect(note).toHaveTextContent('7 places left');
  });

  it('shows nothing when the offer is closed, full or the answer is not an offer', () => {
    const { container, rerender } = show(<LaunchOfferNote launch={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<MemoryRouter><I18nProvider><LaunchOfferNote launch={{ ...LAUNCH, left: 0 }} /></I18nProvider></MemoryRouter>);
    expect(screen.queryByRole('note')).toBeNull();
    rerender(<MemoryRouter><I18nProvider><LaunchOfferNote launch={[]} /></I18nProvider></MemoryRouter>);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('is on the pricing page only while the server sends it', async () => {
    let launch = LAUNCH;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/signup/plans') return { ok: true, status: 200, json: async () => ({ trialDays: 30, signupOpen: true, monthly: 500, yearly: 5000, tiers: [{ key: 'full', monthly: 500, yearly: 5000 }, { key: 'shop', monthly: 300, yearly: 3000 }], launch }) };
      return { ok: false, status: 404, json: async () => null };
    }));
    show(<PricingPage />);
    expect(await screen.findByRole('note')).toHaveTextContent('7 places left');
    cleanup();
    launch = null;
    show(<PricingPage />);
    expect(await screen.findByText('30 days free trial', { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('has every text in English, Hindi and Gujarati', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('launch.') || ['subPage.launchOffer', 'subPage.launchOfferEnded'].includes(k) || k.startsWith('platform.launch'));
    expect(keys.length).toBeGreaterThanOrEqual(8);
    for (const k of keys) {
      expect(hi[k], k).toBeTruthy();
      expect(gu[k], k).toBeTruthy();
    }
  });
});
