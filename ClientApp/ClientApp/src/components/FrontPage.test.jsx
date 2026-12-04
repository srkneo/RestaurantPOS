// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import FrontPage from './FrontPage';

const WHATSAPP_URL = 'https://wa.me/917984106327?text=Hi%2C%20I%20want%20a%20free%20demo%20of%20AllInOne%20POS';

const TYPES = [
  'Restaurant', 'Cafe', 'Takeaway counter', 'Cloud kitchen', 'Bakery', 'Dairy',
  'Sweet and farsan shop', 'Ice-cream parlour', 'Juice bar', 'Tea and coffee stall',
  'Pan shop', 'Food truck', 'Fruit and vegetable shop', 'Meat and fish shop',
];

const FEATURES = [
  'Billing in seconds',
  'Kitchen screen and KOT',
  'Token numbers',
  'Sell by kg or litre',
  'Live stock and recipes',
  'GST bills and Tally',
  'WhatsApp bill and UPI',
  'Day close and Z report',
  'Keeps billing offline',
];

function stubReducedMotion(matches) {
  vi.stubGlobal('matchMedia', vi.fn((query) => ({
    matches: query.includes('prefers-reduced-motion') ? matches : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
}

function show() {
  return render(<MemoryRouter><FrontPage /></MemoryRouter>);
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

describe('FrontPage', () => {
  it('shows the logo and right-aligned navigation links in the header', async () => {
    show();
    const banner = await screen.findByRole('banner', {}, { timeout: 5000 });
    expect(within(banner).getByText('AllInOne POS')).toBeInTheDocument();
    expect(within(banner).getByText('by Vyom Solutions')).toBeInTheDocument();

    const nav = within(banner).getByRole('navigation', { name: 'Page' });
    expect(within(nav).getByRole('link', { name: 'Features' })).toHaveAttribute('href', '#features');
    expect(within(nav).getByRole('link', { name: 'Businesses' })).toHaveAttribute('href', '#types');
    expect(within(nav).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing');
    expect(within(nav).getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login');
    expect(within(nav).getByRole('link', { name: 'Start free trial' })).toHaveAttribute('href', '/signup');
  });

  it('shows the hero headline, trial button, and WhatsApp demo link', async () => {
    show();
    const h1 = await screen.findByRole('heading', { level: 1, name: 'One POS for every counter.' }, { timeout: 5000 });
    expect(h1).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start 30-day free trial' })).toHaveAttribute('href', '/signup');
    const wa = screen.getByRole('link', { name: 'Free demo on WhatsApp' });
    expect(wa).toHaveAttribute('href', WHATSAPP_URL);
    expect(wa).toHaveAttribute('target', '_blank');
  });

  it('supports manual controls, auto-advance every 4 s, hover pause, and reduced motion in the slideshow', () => {
    vi.useFakeTimers();
    stubReducedMotion(false);
    show();

    expect(screen.getByRole('img', { name: 'Billing in a few taps' })).toHaveAttribute('src', '/landing/slide-pos.jpg');

    fireEvent.click(screen.getByRole('button', { name: 'Next screen' }));
    expect(screen.getByRole('img', { name: 'Sell by kg or litre' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Previous screen' }));
    expect(screen.getByRole('img', { name: 'Billing in a few taps' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Previous screen' }));
    expect(screen.getByRole('img', { name: 'Z report in one tap' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show Kitchen screen' }));
    expect(screen.getByRole('img', { name: 'Kitchen screen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show Billing in a few taps' }));
    expect(screen.getByRole('img', { name: 'Billing in a few taps' })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByRole('img', { name: 'Sell by kg or litre' })).toBeInTheDocument();

    const slideshow = screen.getByLabelText('Product screen previews');
    fireEvent.mouseEnter(slideshow);
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByRole('img', { name: 'Sell by kg or litre' })).toBeInTheDocument();
    fireEvent.mouseLeave(slideshow);
  });

  it('does not auto-advance the slideshow when prefers-reduced-motion is reduce', () => {
    vi.useFakeTimers();
    stubReducedMotion(true);
    show();

    expect(screen.getByRole('img', { name: 'Billing in a few taps' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(screen.getByRole('img', { name: 'Billing in a few taps' })).toBeInTheDocument();
  });

  it('lists all 14 business types and all 9 feature cards', () => {
    show();
    for (const type of TYPES) {
      expect(screen.getByText(type, { exact: true })).toBeInTheDocument();
    }
    for (const feature of FEATURES) {
      expect(screen.getByRole('heading', { level: 3, name: feature })).toBeInTheDocument();
    }
  });

  it('renders footer links to Login, Pricing, Terms and Privacy', () => {
    show();
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login');
    expect(within(footer).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing');
    expect(within(footer).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(within(footer).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  });
});
