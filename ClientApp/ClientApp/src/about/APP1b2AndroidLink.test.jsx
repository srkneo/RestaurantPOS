// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import AboutPage from './AboutPage';
import { clearAbout, loadAndroidApp } from './about';

// APP1b2: the About page shows the Android app download only when GET /api/app/android answers a release.
const about = {
  companyName: 'Vyom Solutions', productName: 'AllInOne POS', phone: '+91 94295 49007', whatsApp: null,
  email: null, hours: null, website: null, version: '2.5.14', shopPc: false,
  licenceCustomer: null, licencePlan: null, deviceCode: null,
};

// app: the /api/app/android answer; null = 404, 'throw' = no network.
function server(app) {
  const fetchMock = vi.fn(async (url) => {
    if (String(url) === '/api/app/android') {
      if (app === 'throw') throw new TypeError('Failed to fetch');
      if (!app) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => app };
    }
    return { ok: true, status: 200, json: async () => about };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const wrap = (node) => render(<MemoryRouter><I18nProvider><ToastProvider>{node}</ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  clearAbout();
  vi.unstubAllGlobals();
});

describe('APP1b2 Android app link on the About page', () => {
  it('shows the download link and the app version when the server has the app', async () => {
    const fetchMock = server({ version: '2.5.15', url: '/app/allinone-pos.apk' });
    wrap(<AboutPage />);
    const link = await screen.findByRole('link', { name: 'Android app' }, { timeout: 5000 });
    expect(link).toHaveAttribute('href', '/app/allinone-pos.apk');
    expect(screen.getByText('v2.5.15')).toBeInTheDocument();
    expect(screen.getByText('v2.5.14')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/app/android');
  });

  it('shows no link when the server has no app (404)', async () => {
    server(null);
    wrap(<AboutPage />);
    expect(await screen.findByText('Made by Vyom Solutions', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await loadAndroidApp()).toBeNull();
    expect(screen.queryByRole('link', { name: 'Android app' })).not.toBeInTheDocument();
  });

  it('still shows the page when the app check fails', async () => {
    server('throw');
    wrap(<AboutPage />);
    expect(await screen.findByText('Made by Vyom Solutions', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Android app' })).not.toBeInTheDocument();
  });

  it('accepts only a release number and a download on this site', async () => {
    server({ version: '2.5.15', url: '/app/allinone-pos.apk' });
    expect(await loadAndroidApp()).toEqual({ version: '2.5.15', url: '/app/allinone-pos.apk' });
    server({ version: '2.5.15', url: 'https://evil.test/allinone-pos.apk' });
    expect(await loadAndroidApp()).toBeNull();
    server({ version: '2.5.15', url: '/app/../secret.apk' });
    expect(await loadAndroidApp()).toBeNull();
    server({ version: '2.5.15', url: '/app/allinone-pos.exe' });
    expect(await loadAndroidApp()).toBeNull();
    server({ version: '2.5.15-rc.1', url: '/app/allinone-pos.apk' });
    expect(await loadAndroidApp()).toBeNull();
    server({ url: '/app/allinone-pos.apk' });
    expect(await loadAndroidApp()).toBeNull();
    server('throw');
    expect(await loadAndroidApp()).toBeNull();
  });
});
