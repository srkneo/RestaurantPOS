// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import OfflineBanner from './OfflineBanner';
import { saveOffline, listOffline, resetOfflineForTests } from './orderQueue';
import { resetReachForTests } from './serverReach';
import { clearAbout } from '../about/about';
import StateMessage from '../ui/StateMessage';

const order = (id, name) => ({ clientOrderId: id, orderType: 'Takeaway', customerName: name, items: [{ menuItemId: 1, quantity: 1 }] });
const renderBanner = () => render(<I18nProvider><ToastProvider><OfflineBanner /></ToastProvider></I18nProvider>);

beforeEach(() => { resetOfflineForTests(); resetReachForTests(); clearAbout(); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Offline banner', () => {
  it('shows nothing when online with no waiting orders', async () => {
    vi.stubGlobal('fetch', vi.fn());
    renderBanner();
    await new Promise((r) => setTimeout(r, 20));
    // (the toast area of ToastProvider is always on the page, so check the banner's own texts)
    expect(screen.queryByText('No connection to the server.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send now' })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows waiting orders while the server is down, then sends them', async () => {
    await saveOffline(order('a', 'Asha'));
    let up = false;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (!up) throw new TypeError('Failed to fetch');
      return { ok: true, status: 200, json: async () => ({ orderId: 9, tokenNumber: 12 }) };
    }));
    renderBanner();
    expect(await screen.findByText('1 order(s) waiting to be sent.')).toBeInTheDocument();

    up = true;
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText('Offline order sent. Token 12')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('1 order(s) waiting to be sent.')).not.toBeInTheDocument());
    expect(await listOffline()).toHaveLength(0);
  });

  it('shows a refused order with its reason and lets the cashier remove it', async () => {
    await saveOffline(order('bad', 'Ravi'));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ message: 'An item in the order is not on the menu.' }) })));
    renderBanner();
    expect(await screen.findByText(/An item in the order is not on the menu\./)).toBeInTheDocument();
    expect(screen.getByText(/Ravi/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(async () => expect(await listOffline()).toHaveLength(0));
  });

  // SHOPOFF1 (owner, 25 Dec 2026): her shop PC said "No connection to the server." as soon as the internet was away.
  const server = (answers) => vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/about') return { ok: true, status: 200, json: async () => ({ shopPc: answers.shopPc }) };
    if (!answers.up) throw new TypeError('Failed to fetch');
    return { ok: answers.status === 200, status: answers.status, json: async () => ({}) };
  }));

  it('SHOPOFF1 without internet a shop PC whose POS answers shows no bar', async () => {
    server({ up: true, status: 200, shopPc: true });
    renderBanner();
    fireEvent(window, new Event('offline'));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/health', expect.anything()));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('No connection to the server.')).not.toBeInTheDocument();
  });

  it('SHOPOFF1 negative: the POS does not answer, or a proxy says it is down; the bar says what to do and goes away again', async () => {
    const answers = { up: true, status: 502, shopPc: true };
    server(answers);
    renderBanner();
    fireEvent(window, new Event('offline'));
    expect(await screen.findByText('No connection to the server.')).toBeInTheDocument();
    expect(await screen.findByText(/The shop PC does not answer/)).toBeInTheDocument();
    answers.status = 200;
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(screen.queryByText('No connection to the server.')).not.toBeInTheDocument());
  });

  it('OFFTXT1 a page that cannot load says that there is no connection, in the cloud with the hint about kept orders', async () => {
    server({ up: false, shopPc: false });
    render(<I18nProvider><ToastProvider><OfflineBanner /><StateMessage kind="error" /></ToastProvider></I18nProvider>);
    expect(await screen.findByText('No connection, so this page cannot be shown now. Nothing is lost.')).toBeInTheDocument();
    expect(screen.getByText(/New orders are kept on this device/)).toBeInTheDocument();
  });

  it('OFFTXT1 negative: an error while the POS answers stays an error', async () => {
    server({ up: true, status: 200, shopPc: false });
    render(<I18nProvider><ToastProvider><OfflineBanner /><StateMessage kind="error" /></ToastProvider></I18nProvider>);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/health', expect.anything()));
    expect(screen.getByText('Something went wrong. Please try again.')).toBeInTheDocument();
  });
});
