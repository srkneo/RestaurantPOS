// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider, translate } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog, { MIXED_GST_MESSAGE } from './BillDialog';

// GST1a3b: the server refuses a GST bill that mixes dishes outside GST (alcohol) with other dishes (GST1a3a);
// the bill window shows that message in the cashier's language.
const SERVER_MESSAGE = 'Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes. Bill them on their own bill.';

function mockApi(postAnswer) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push({ key, body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'x@test.local', roles: ['cashier'] }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: false }) };
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) };
    if (key === 'GET /api/orders/4/bill') return { ok: false, status: 404, json: async () => ({}) };
    if (key === 'POST /api/orders/4/bill') return postAnswer;
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderDialog = (lang = 'en') => render(
  <I18nProvider initialLang={lang}>
    <AuthProvider>
      <ToastProvider>
        <BillDialog orderId={4} onClose={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>
);

const refused = (message) => ({ ok: false, status: 400, json: async () => ({ message }) });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GST1a3b mixed GST bill message in the bill window', () => {
  it('uses the same words as the server', () => {
    expect(MIXED_GST_MESSAGE).toBe(SERVER_MESSAGE);
    expect(translate('en', 'bill.mixedGst')).toBe(SERVER_MESSAGE);
  });

  it('shows the message when Make bill is refused for a mixed order (negative)', async () => {
    const calls = mockApi(refused(SERVER_MESSAGE));
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Make bill' }, { timeout: 5000 }));
    expect(await screen.findByText(SERVER_MESSAGE)).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/orders/4/bill')).toBe(true);
  });

  it('shows the message in Gujarati for a Gujarati cashier', async () => {
    mockApi(refused(SERVER_MESSAGE));
    renderDialog('gu');
    fireEvent.click(await screen.findByRole('button', { name: translate('gu', 'bill.make') }, { timeout: 5000 }));
    expect(await screen.findByText(translate('gu', 'bill.mixedGst'))).toBeInTheDocument();
    expect(screen.queryByText(SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('still shows any other refusal as the server wrote it', async () => {
    mockApi(refused('The order has no items.'));
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Make bill' }, { timeout: 5000 }));
    expect(await screen.findByText('The order has no items.')).toBeInTheDocument();
  });
});
