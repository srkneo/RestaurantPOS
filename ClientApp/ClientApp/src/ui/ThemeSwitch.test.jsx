// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import ThemeSwitch, { ThemeOfPage } from './ThemeSwitch';
import { applyTheme, installTheme } from './themeMode';

const shown = () => document.documentElement.dataset.bsTheme ?? 'light';
let go;
function Go() {
  go = useNavigate();
  return null;
}
const page = (at = '/pos') => render(<MemoryRouter initialEntries={[at]}><I18nProvider><ThemeOfPage /><Go /><ThemeSwitch /></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.bsTheme;
});

describe('DARK1 light and dark colours', () => {
  it('is light until somebody chooses dark, and remembers it on this device', () => {
    page();
    expect(shown()).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Dark colours' }));
    expect(shown()).toBe('dark');
    cleanup();
    delete document.documentElement.dataset.bsTheme;
    page('/retail/billing');
    expect(shown()).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Light colours' }));
    expect(shown()).toBe('light');
    expect(localStorage.getItem('pos-theme')).toBe('light');
  });

  it.each(['/', '/print/bill/5', '/t/abc', '/bill/abc', '/bill/khata/abc', '/feedback/abc', '/retail/display', '/terms', '/privacy', '/pricing'])('keeps %s light: guests, the website and paper (neg)', (path) => {
    localStorage.setItem('pos-theme', 'dark');
    applyTheme('/pos');
    expect(shown()).toBe('dark');
    applyTheme(path);
    expect(shown()).toBe('light');
  });

  it.each(['/printer', '/tokens', '/retail/billing', '/admin/billing', '/login'])('makes %s dark', (path) => {
    localStorage.setItem('pos-theme', 'dark');
    applyTheme(path);
    expect(shown()).toBe('dark');
  });

  it('changes with the page', () => {
    localStorage.setItem('pos-theme', 'dark');
    page('/orders');
    expect(shown()).toBe('dark');
    act(() => { go('/print/bill/5'); });
    expect(shown()).toBe('light');
    act(() => { go('/orders'); });
    expect(shown()).toBe('dark');
  });

  it('is light while something is printed, and follows another window of this device', () => {
    window.history.replaceState(null, '', '/pos');
    localStorage.setItem('pos-theme', 'dark');
    installTheme();
    expect(shown()).toBe('dark');
    window.dispatchEvent(new Event('beforeprint'));
    expect(shown()).toBe('light');
    window.dispatchEvent(new Event('afterprint'));
    expect(shown()).toBe('dark');
    localStorage.setItem('pos-theme', 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: 'pos-theme' }));
    expect(shown()).toBe('light');
    window.history.replaceState(null, '', '/');
  });

  it('works for this visit when the browser keeps nothing (neg)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    page();
    fireEvent.click(screen.getByRole('button', { name: 'Dark colours' }));
    expect(shown()).toBe('dark');
  });

  // The colours of words on the page, a card and a field: at least 4.5 to 1 (WCAG AA), so nobody has to guess.
  it.each(['--pos-text', '--pos-muted', '--pos-placeholder', '--pos-danger', '--bs-link-color'])('has readable words in the dark: %s', (name) => {
    const css = readFileSync(resolve(__dirname, '../dark.css'), 'utf8');
    const colour = (key) => new RegExp(`${key}: #([0-9A-F]{6});`).exec(css)[1];
    const light = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    ['--pos-bg', '--pos-surface', '--pos-field-bg'].forEach((ground) => {
      expect((light(colour(name)) + 0.05) / (light(colour(ground)) + 0.05)).toBeGreaterThanOrEqual(4.5);
    });
  });
});
