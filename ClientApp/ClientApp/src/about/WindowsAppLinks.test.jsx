// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import WindowsAppLinks from './WindowsAppLinks';
import { loadWindowsApp } from './about';

let keys = ['retail'];
vi.mock('../CapabilityContext', async (original) => ({
  ...(await original()),
  useCapabilities: () => ({ keys, loading: false, has: (key) => keys.includes(key) }),
}));

const item = (edition, more = {}) => ({ edition, shop: false, url: `/app/windows/AllInOnePOS-${edition === 'grocery' ? 'Grocery' : 'Restaurant'}-Setup-3.2.1.exe`, size: 37145192, sha256: 'a', ...more });
const both = { version: '3.2.1', installers: [item('restaurant'), item('grocery')] };
const server = (answer) => vi.stubGlobal('fetch', vi.fn(async () => {
  if (answer === 'throw') throw new TypeError('Failed to fetch');
  return answer ? { ok: true, json: async () => answer } : { ok: false, status: 404 };
}));
const show = () => render(<I18nProvider initialLang="en"><WindowsAppLinks /></I18nProvider>);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('WIN1c Windows app on the About page', () => {
  it.each([[['retail'], ['Grocery', 'Restaurant']], [['tables'], ['Restaurant', 'Grocery']]])('offers the app for this business first (%s)', async (features, order) => {
    keys = features;
    server(both);
    show();
    const links = await screen.findAllByRole('link', { name: /^AllInOne POS/ });
    expect(links.map((l) => l.textContent)).toEqual(order.map((n) => `AllInOne POS ${n} (35 MB)`));
    expect(links[0]).toHaveClass('btn-success');
    expect(links[1]).not.toHaveClass('btn-success');
    expect(links[0]).toHaveAttribute('href', `/app/windows/AllInOnePOS-${order[0]}-Setup-3.2.1.exe`);
    expect(screen.getByRole('link', { name: 'How to install it' })).toHaveAttribute('href', '/api/public/guide/16-windows-app');
  });

  it('shows nothing without installers, for shop PC installers only, or without internet (neg)', async () => {
    for (const answer of [null, 'throw', { version: '3.2.1', installers: [item('grocery', { shop: true })] }]) {
      server(answer);
      show();
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      expect(screen.queryByTestId('windows-app-links')).toBeNull();
      cleanup();
    }
  });

  it('takes only downloads of this site and a release number (neg)', async () => {
    for (const wrong of [
      { ...both, version: '3.2.1-rc.1' }, { version: '3.2.1' }, [], { version: '3.2.1', installers: [item('grocery', { url: 'https://evil.test/a.exe' })] },
      { version: '3.2.1', installers: [item('pharmacy')] }, { version: '3.2.1', installers: [null, item('grocery', { url: '/app/windows/x.exe' })] },
    ]) {
      server(wrong);
      expect(await loadWindowsApp()).toBeNull();
    }
    server(both);
    expect((await loadWindowsApp()).installers).toHaveLength(2);
  });
});
