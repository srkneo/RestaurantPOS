// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import KitchenDisplay from './KitchenDisplay';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// KDSR1 (Mahesh, 9 Dec): the kitchen screen's Ready tokens get Handed over (takeaway) / Food delivered (dine-in),
// like the Orders page, so the token leaves the token screen when the customer has the food.
function stub(orders, putReply = { ok: true, status: 200, json: async () => ({}) }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET', body: options?.body ? JSON.parse(options.body) : null });
    if (url === '/api/orders') return { ok: true, json: async () => orders };
    if (options?.method === 'PUT') return putReply;
    return { ok: false, json: async () => ({}) };
  }));
  return calls;
}

const ready = (id, token, orderType = 'Takeaway', version = 3) => ({
  id, tokenNumber: token, orderType, customerName: 'Asha', tableId: orderType === 'DineIn' ? 1 : null,
  status: 'Ready', version, createdAt: new Date().toISOString(), readyAt: new Date().toISOString(), items: [],
});

const renderKitchen = () => render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('KDSR1 Handed over on the kitchen screen', () => {
  it('a token ready for more than 15 minutes leaves the kitchen Ready list, like the token screen', async () => {
    const old = { ...ready(1, 1), readyAt: new Date(Date.now() - 20 * 60000).toISOString() };
    const fresh = { ...ready(2, 2), readyAt: new Date(Date.now() - 5 * 60000).toISOString() };
    stub([old, fresh]);
    renderKitchen();
    const strip = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    expect(within(strip).getByText('Token 2')).toBeInTheDocument();
    expect(within(strip).queryByText('Token 1')).not.toBeInTheDocument();
  });

  it('takeaway: Handed over completes the order, removes the token and shows the done message', async () => {
    const calls = stub([ready(4, 99), ready(5, 100)]);
    renderKitchen();
    const strip = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    const item = within(strip).getByText('Token 99').closest('li');
    fireEvent.click(within(item).getByRole('button', { name: 'Handed over' }));
    expect(await screen.findByText('Token 99 done.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')).toEqual({ url: '/api/orders/4/status', method: 'PUT', body: { status: 'Completed', version: 3 } });
    await waitFor(() => expect(within(strip).queryByText('Token 99')).not.toBeInTheDocument());
    expect(within(strip).getByText('Token 100')).toBeInTheDocument();
  });

  it('dine-in: Food delivered marks it Served', async () => {
    const calls = stub([ready(7, 12, 'DineIn', 5)]);
    renderKitchen();
    const strip = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    fireEvent.click(within(strip).getByRole('button', { name: 'Food delivered' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ status: 'Served', version: 5 }));
    await waitFor(() => expect(within(strip).queryByText('Token 12')).not.toBeInTheDocument());
  });

  // KBACK1 (owner, 24 Dec 2026)
  it('Ready pressed by mistake: Not ready yet brings the ticket back on the screen', async () => {
    const calls = stub([ready(4, 99)]);
    renderKitchen();
    const strip = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    fireEvent.click(within(strip).getByRole('button', { name: 'Not ready yet' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ status: 'Preparing', version: 3 }));
    expect(await screen.findByRole('button', { name: /Mark ready/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Ready tokens' })).not.toBeInTheDocument();
  });

  it('a refused change keeps the token and shows an error', async () => {
    stub([ready(4, 99)], { ok: false, status: 400, json: async () => ({ message: 'nope' }) });
    renderKitchen();
    const strip = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    fireEvent.click(within(strip).getByRole('button', { name: 'Handed over' }));
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(within(strip).getByText('Token 99')).toBeInTheDocument();
  });
});
