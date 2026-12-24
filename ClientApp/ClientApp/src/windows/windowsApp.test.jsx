// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import WindowsEditionNote from './WindowsEditionNote';
import { isOtherEdition, windowsApp, windowsEdition } from './windowsApp';

let keys = ['retail'];
vi.mock('../CapabilityContext', async (original) => ({
  ...(await original()),
  useCapabilities: () => ({ keys, loading: false, has: (key) => keys === null || keys.includes(key) }),
}));

const FOOD = ['tables', 'stock', 'tokens'];
const GROCERY = ['retail'];
const app = (edition) => { window.allInOnePos = { platform: 'windows', version: '3.2.1', edition, printers: [] }; };
const show = () => render(<MemoryRouter><I18nProvider initialLang="en"><WindowsEditionNote /></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  delete window.allInOnePos;
  sessionStorage.clear();
});

describe('WIN1a the Windows app', () => {
  it('is there only when the app says so (neg: a browser, another platform, an unknown edition)', () => {
    expect(windowsApp()).toBeNull();
    window.allInOnePos = { platform: 'android', edition: 'grocery' };
    expect(windowsApp()).toBeNull();
    app('grocery');
    expect(windowsApp().version).toBe('3.2.1');
    expect(windowsEdition()).toBe('grocery');
    app('pharmacy');
    expect(windowsEdition()).toBeNull();
    expect(isOtherEdition(null, true)).toBe(false);
  });

  it.each([['restaurant', GROCERY, 'your business is a grocery store'], ['grocery', FOOD, 'your business is not a grocery store']])(
    'the %s app of the other kind of business shows a note that can be closed', (edition, features, text) => {
      app(edition);
      keys = features;
      show();
      expect(screen.getByRole('status')).toHaveTextContent(text);
      expect(screen.getByRole('link', { name: 'Get the app made for your business' })).toHaveAttribute('href', '/about');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('status')).toBeNull();
      cleanup();
      show();
      expect(screen.queryByRole('status')).toBeNull();
    });

  it('shows nothing for the right app, in a browser and while the features are not known (neg)', () => {
    for (const [edition, features] of [['restaurant', FOOD], ['grocery', GROCERY], [null, GROCERY], ['restaurant', null]]) {
      if (edition) app(edition);
      else delete window.allInOnePos;
      keys = features;
      show();
      expect(screen.queryByTestId('windows-edition-note')).toBeNull();
      cleanup();
    }
  });

  it('one app, one test: no other file of the web app looks at allInOnePos or talks to the app', () => {
    const src = path.resolve(__dirname, '..');
    const files = fs.readdirSync(src, { recursive: true }).filter((f) => /\.(js|jsx)$/.test(f) && !/\.test\./.test(f));
    const readers = files.filter((f) => fs.readFileSync(path.join(src, f), 'utf8').match(/allInOnePos|chrome\??\.webview/)).map((f) => f.replaceAll('\\', '/'));
    expect(readers).toEqual(['windows/windowsApp.js']);
  });
});
