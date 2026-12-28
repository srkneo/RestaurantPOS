// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import StoreBrand from './StoreBrand';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Store name in the header', () => {
  it('shows the restaurant name and logo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ restaurantName: 'Shree Krishna Dining', outletName: 'Anand', hasLogo: true }) })));
    const { container } = render(<I18nProvider><StoreBrand /></I18nProvider>);
    expect(await screen.findByText('Shree Krishna Dining')).toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', '/api/store/logo');
  });

  it('falls back to the app name', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    const { container } = render(<I18nProvider><StoreBrand /></I18nProvider>);
    expect(await screen.findByText('AllInOne POS')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  // WHERE1: which version is open.
  const status = (answer) => vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/licence/status' ? answer() : { ok: true, json: async () => ({ restaurantName: 'Shree' }) })));
  it.each([[true, 'Shop PC version'], [false, 'Online version']])('says which version is open (licence %s)', async (required, words) => {
    status(() => ({ ok: true, json: async () => ({ required }) }));
    render(<I18nProvider><StoreBrand /></I18nProvider>);
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it.each([
    ['no internet', () => { throw new TypeError('offline'); }],
    ['a refusal', () => ({ ok: false, status: 500, json: async () => ({}) })],
    ['an answer without the word', () => ({ ok: true, json: async () => ({}) })],
  ])('says nothing with %s (neg)', async (_, answer) => {
    status(answer);
    render(<I18nProvider><StoreBrand /></I18nProvider>);
    await screen.findByText('Shree');
    expect(screen.queryByTestId('pos-where')).toBeNull();
  });
});
