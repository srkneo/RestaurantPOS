// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { CapabilityProvider } from '../CapabilityContext';
import OrderHistory from './OrderHistory';

const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const ORDERS = [
  { id: 1, tokenNumber: 1, orderType: 'Takeaway', customerName: 'Asha', status: 'Received', version: 1, createdAt: '2026-12-01T07:00:00Z', items: [{ quantity: 1, itemName: 'Paneer', unitPrice: 100 }] },
];

function mockApi(capabilities) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities }) };
    return { ok: true, status: 200, json: async () => ORDERS };
  }));
}

function renderPage() {
  render(
    <MemoryRouter>
      <CapabilityProvider>
        <I18nProvider initialLang="en">
          <ToastProvider>
            <OrderHistory />
          </ToastProvider>
        </I18nProvider>
      </CapabilityProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Orders page per kitchen/tokens capabilities (FIX10)', () => {
  it('hides Handed over and KOT when the business has neither kitchen-screen nor tokens', async () => {
    mockApi(['loyalty', 'stock', 'sell-by-weight', 'simple-counter', 'shifts', 'credit-notes', 'expenses']);
    renderPage();

    await screen.findByText(/Paneer/, {}, { timeout: 5000 });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Handed over' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'KOT' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Bill' })).toBeInTheDocument();
  });

  it('shows Handed over and KOT when the business has kitchen-screen or tokens', async () => {
    mockApi(['tokens', 'stock']);
    renderPage();

    await screen.findByText(/Paneer/, {}, { timeout: 5000 });
    expect(await screen.findByRole('button', { name: 'Handed over' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'KOT' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bill' })).toBeInTheDocument();
  });
});
