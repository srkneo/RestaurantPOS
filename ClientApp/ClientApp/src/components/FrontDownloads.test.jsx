// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import FrontPage from './FrontPage';

const item = (edition, shop) => ({ edition, shop, size: (shop ? 260 : 35) * 1048576, url: `/app/windows/AllInOnePOS-${edition === 'grocery' ? 'Grocery' : 'Restaurant'}${shop ? '-ShopPC' : ''}-Setup-3.2.4.exe` });
const all = [item('restaurant', false), item('grocery', false), item('restaurant', true), item('grocery', true)];

function show({ installers, android, fails = false }) {
  const answers = { '/api/app/windows': installers && { version: '3.2.4', installers }, '/api/app/android': android };
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (fails) throw new TypeError('Failed to fetch');
    return { ok: Boolean(answers[url]), json: async () => answers[url] ?? null };
  }));
  return render(<MemoryRouter><FrontPage /></MemoryRouter>);
}
const nav = () => within(screen.getByRole('navigation', { name: 'Page' }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('INSTMAIN1 every installer on the main page', () => {
  it('shows the four Windows installers and the Android app, linked from the top', async () => {
    show({ installers: all, android: { version: '3.2.4', url: '/app/allinone-pos.apk' } });
    const shop = within(await screen.findByTestId('front-download-shop'));
    expect(shop.getByRole('link', { name: 'Restaurant or cafe (260 MB)' })).toHaveAttribute('href', '/app/windows/AllInOnePOS-Restaurant-ShopPC-Setup-3.2.4.exe');
    expect(shop.getByRole('link', { name: 'Grocery store (260 MB)' })).toHaveAttribute('href', '/app/windows/AllInOnePOS-Grocery-ShopPC-Setup-3.2.4.exe');
    // SELF1b: the trial needs no key.
    expect(shop.getByText(/it starts with your mobile number, no licence key/)).toBeInTheDocument();
    expect(shop.getByRole('link', { name: 'How to install it' })).toHaveAttribute('href', '/api/public/guide/17-windows-shop-pc');
    const web = within(screen.getByTestId('front-download-web'));
    expect(web.getByRole('link', { name: 'Grocery store (35 MB)' })).toHaveAttribute('href', '/app/windows/AllInOnePOS-Grocery-Setup-3.2.4.exe');
    const android = within(await screen.findByTestId('front-download-android'));
    expect(android.getByRole('link', { name: 'Android app' })).toHaveAttribute('href', '/app/allinone-pos.apk');
    expect(android.getByText(/\/app\/allinone-pos\.apk$/)).toBeInTheDocument();
    // SELF1: the page with the steps; the files are on the main page too.
    expect(nav().getByRole('link', { name: 'Download' })).toHaveAttribute('href', '/download');
  });

  it('shows only what the server has (neg)', async () => {
    show({ installers: [item('grocery', true)] });
    const shop = within(await screen.findByTestId('front-download-shop'));
    expect(shop.queryByRole('link', { name: /^Restaurant/ })).toBeNull();
    expect(screen.queryByTestId('front-download-web')).toBeNull();
    expect(screen.queryByTestId('front-download-android')).toBeNull();
  });

  it.each([[{}], [{ fails: true }], [{ installers: [], android: { version: '3.2.4', url: 'https://evil.test/a.apk' } }]])('no empty part and no dead link without files (neg)', async (server) => {
    show(server);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('heading', { name: 'Download the app' })).toBeNull();
    expect(nav().getByRole('link', { name: 'Download' })).toHaveAttribute('href', '/download');
  });
});
