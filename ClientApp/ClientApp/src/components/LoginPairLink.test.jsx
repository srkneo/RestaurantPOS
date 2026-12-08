// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../AuthContext';
import { I18nProvider } from '../i18n/I18nContext';
import Login from './Login';

// KDS1b: the login page offers "Use this screen as a kitchen screen" -> /pair.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Login page kitchen screen link', () => {
  it('links to /pair', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
    render(<MemoryRouter><I18nProvider><AuthProvider><Login /></AuthProvider></I18nProvider></MemoryRouter>);
    const link = await screen.findByRole('link', { name: 'Use this screen as a kitchen screen' });
    expect(link).toHaveAttribute('href', '/pair');
  });
});
