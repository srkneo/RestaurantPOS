// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { CapabilityProvider } from '../CapabilityContext';
import SettingsPage from './SettingsPage';

const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const BASE = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: false,
  tokenSound: 'voice', tokenVoiceLanguage: 'en',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderPage = () => render(<CapabilityProvider><I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider></CapabilityProvider>);

describe('Settings token sound and voice language (TOK1b)', () => {
  it('shows sound mode and voice language with tokens and saves changes', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (url === '/api/me/capabilities') return { ok: true, json: async () => ({ capabilities: ['kitchen-screen', 'tokens'] }) };
      if (url === '/api/admin/settings/outlet-type') return { ok: true, json: async () => ({ outletType: 'takeaway-counter', name: 'Takeaway counter' }) };
      if (options?.method === 'PUT') return { ok: true, json: async () => JSON.parse(options.body) };
      return { ok: true, json: async () => BASE };
    }));

    renderPage();
    const soundSelect = await screen.findByLabelText('Call ready tokens on the token screen', {}, { timeout: 5000 });
    const langSelect = screen.getByLabelText('Voice language');
    expect(soundSelect).toHaveValue('voice');
    expect(langSelect).toHaveValue('en');

    fireEvent.change(soundSelect, { target: { value: 'chime' } });
    fireEvent.change(langSelect, { target: { value: 'gu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(JSON.parse(put.options.body)).toMatchObject({ tokenSound: 'chime', tokenVoiceLanguage: 'gu' });
  });

  it('hides token sound settings without tokens capability', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/me/capabilities') return { ok: true, json: async () => ({ capabilities: ['stock', 'simple-counter'] }) };
      if (url === '/api/admin/settings/outlet-type') return { ok: true, json: async () => ({ outletType: 'dairy', name: 'Dairy' }) };
      return { ok: true, json: async () => ({ ...BASE, simpleCounter: true }) };
    }));

    renderPage();
    expect(await screen.findByRole('heading', { name: 'Business day' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Call ready tokens on the token screen')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Voice language')).not.toBeInTheDocument();
  });
});
