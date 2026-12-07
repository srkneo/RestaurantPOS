// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { CapabilityProvider } from '../CapabilityContext';
import OrderHistory from './OrderHistory';

const auth = vi.hoisted(() => ({ value: { user: { email: 'cashier@pos.local', roles: ['cashier'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const ORDERS = [
  { id: 1, tokenNumber: 11, orderType: 'Takeaway', customerName: 'Ravi', status: 'Ready', version: 2, createdAt: '2026-12-07T08:00:00Z', items: [{ quantity: 1, itemName: 'Vada Pav', unitPrice: 25 }] },
  { id: 2, tokenNumber: 12, tableId: 2, orderType: 'DineIn', status: 'Ready', version: 2, createdAt: '2026-12-07T08:01:00Z', items: [{ quantity: 1, itemName: 'Tea', unitPrice: 15 }] },
  { id: 3, tokenNumber: 13, orderType: 'Takeaway', customerName: 'Meena', status: 'Preparing', version: 1, createdAt: '2026-12-07T08:02:00Z', items: [{ quantity: 1, itemName: 'Samosa', unitPrice: 20 }] },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'cashier@pos.local', roles: ['cashier'] } };
});

describe('Orders page Call again (TOK1b)', () => {
  it('shows Call again only on Ready takeaway orders when tokens enabled and surfaces 429 error', async () => {
    let callReply = { ok: true, status: 200, json: async () => ({ orderId: 1, tokenNumber: 11 }) };
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/me/capabilities') return { ok: true, json: async () => ({ capabilities: ['kitchen-screen', 'tokens', 'tables'] }) };
      if (url === '/api/tokens/1/call') return callReply;
      return { ok: true, json: async () => ORDERS };
    }));

    render(<CapabilityProvider><MemoryRouter><I18nProvider><ToastProvider><OrderHistory /></ToastProvider></I18nProvider></MemoryRouter></CapabilityProvider>);

    const rows = await screen.findAllByRole('row', {}, { timeout: 5000 });
    expect(screen.getAllByRole('button', { name: 'Call again' })).toHaveLength(1);
    const readyRow = rows.find((r) => within(r).queryByText('Vada Pav', { exact: false }));
    fireEvent.click(within(readyRow).getByRole('button', { name: 'Call again' }));
    expect(await screen.findByText('Calling token 11.')).toBeInTheDocument();

    callReply = { ok: false, status: 429, json: async () => ({ code: 'call-too-soon', message: 'Please wait a few seconds before calling this token again.' }) };
    fireEvent.click(within(readyRow).getByRole('button', { name: 'Call again' }));
    expect(await screen.findByText('Please wait a few seconds before calling this token again.')).toBeInTheDocument();
  });
});
