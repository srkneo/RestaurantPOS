// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { clearAbout } from '../about/about';
import { I18nProvider } from '../i18n/I18nContext';
import DownloadPage from './DownloadPage';

const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130';
const item = (edition, shop) => ({ edition, shop, size: (shop ? 260 : 35) * 1048576, url: `/app/windows/AllInOnePOS-${edition === 'grocery' ? 'Grocery' : 'Restaurant'}${shop ? '-ShopPC' : ''}-Setup-3.2.8.exe` });

function show(installers, agent = PC, lang = 'en') {
  clearAbout();
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
  const answers = { '/api/app/windows': installers && { version: '3.2.8', installers }, '/api/about': { whatsApp: '7984106327' }, '/api/signup/plans': { tiers: [{ key: 'full', yearly: 5000 }, { key: 'shop', yearly: 3000 }] } };
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: Boolean(answers[url]), json: async () => answers[url] ?? null })));
  return render(<MemoryRouter><I18nProvider initialLang={lang}><DownloadPage /></I18nProvider></MemoryRouter>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('SELF1 download page', () => {
  it('gives the installer of the chosen kind of business, with steps and the price', async () => {
    show([item('restaurant', false), item('grocery', false), item('restaurant', true), item('grocery', true)]);
    expect(await screen.findByRole('link', { name: 'Download (260 MB)' })).toHaveAttribute('href', '/app/windows/AllInOnePOS-Restaurant-ShopPC-Setup-3.2.8.exe');
    fireEvent.click(screen.getByRole('button', { name: 'Grocery store, supermarket' }));
    expect(screen.getByRole('link', { name: 'Download (260 MB)' })).toHaveAttribute('href', '/app/windows/AllInOnePOS-Grocery-ShopPC-Setup-3.2.8.exe');
    expect(screen.getByRole('link', { name: 'AllInOne POS Grocery (35 MB)' })).toBeInTheDocument();
    expect(screen.getByText(/Next → Install → Finish/)).toBeInTheDocument();
    expect(await screen.findByText(/Restaurants and grocery stores ₹5,000 a year, shops and counters ₹3,000 a year/)).toBeInTheDocument();
    expect(screen.queryByText(/This is not a Windows PC/)).toBeNull();
  });

  it('tells a phone to open the page on the PC', async () => {
    show([item('restaurant', true)], 'Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile');
    expect(await screen.findByText(/This is not a Windows PC. Open .*\/download on the PC in your shop/)).toBeInTheDocument();
  });

  it('without an installer it offers the web and WhatsApp, and no dead button (neg)', async () => {
    show([item('restaurant', false)]);
    expect(await screen.findByTestId('download-soon')).toHaveTextContent('not ready to download yet');
    expect(screen.queryByRole('link', { name: /^Download \(/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Start on the web' })).toHaveAttribute('href', '/signup');
    cleanup();
    show(null, PC, 'gu');
    expect(await screen.findByTestId('download-soon')).toHaveTextContent('તૈયાર નથી');
  });
});
