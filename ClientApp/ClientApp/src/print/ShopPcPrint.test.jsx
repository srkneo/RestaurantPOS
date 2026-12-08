// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterSettingsCard from './PrinterSettingsCard';
import { printDocument } from './directPrint';
import { setPrinter } from './printerSetting';
import { resetShopPc, refreshShopPc, isShopPcAvailable, sendShopPc, toBase64 } from './routes/shopPc';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

// PRN4: phones print through the shop PC (shop PC edition). The cloud has no such printer.
const ROUTE = 'Printer on the shop PC';
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

function stubApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    calls.push({ url, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null });
    const handler = routes[`${options.method ?? 'GET'} ${url}`] ?? routes[url];
    if (typeof handler === 'function') return handler(options);
    if (handler) return handler;
    if (url === '/api/print-settings') return json(200, { paperWidth: 58, printLanguage: 'en' });
    if (url === '/api/about') return json(200, { productName: 'AllInOne POS' });
    return json(404, {});
  }));
  return calls;
}

const renderCard = () => render(<I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider>);
const tick = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => { resetShopPc(); localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); resetShopPc(); localStorage.clear(); });

describe('PRN4 printer on the shop PC: route', () => {
  it('is offered only when the server says a shop PC printer is set up', async () => {
    stubApi({ '/api/print/shop-printer': json(200, { available: true }) });
    expect(isShopPcAvailable()).toBe(false);
    await refreshShopPc();
    expect(isShopPcAvailable()).toBe(true);
    stubApi({ '/api/print/shop-printer': json(200, { available: false }) });
    await refreshShopPc();
    expect(isShopPcAvailable()).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await refreshShopPc();
    expect(isShopPcAvailable()).toBe(false);
  });

  it('before the first answer, a device that already chose the shop PC keeps it', () => {
    setPrinter({ route: 'shop-pc' });
    expect(isShopPcAvailable()).toBe(true);
  });

  it('the printer card lists it after the server answers, and not on the cloud', async () => {
    stubApi({ '/api/print/shop-printer': json(200, { available: true }) });
    renderCard();
    expect(await screen.findByRole('option', { name: ROUTE })).toBeInTheDocument();
    cleanup();
    resetShopPc();
    stubApi({ '/api/print/shop-printer': json(200, { available: false }) });
    renderCard();
    await tick();
    expect(within(screen.getByLabelText('Print with')).queryByRole('option', { name: ROUTE })).not.toBeInTheDocument();
  });

  it('sends the bytes as base64 with the kind and id', async () => {
    const calls = stubApi({ 'POST /api/print/raw': json(200, { printed: true }) });
    await sendShopPc(new Uint8Array([27, 64, 65]), { kind: 'kot', id: 5 });
    expect(calls[0]).toEqual({ url: '/api/print/raw', method: 'POST', body: { kind: 'kot', refId: 5, data: 'G0BB' } });
    const big = new Uint8Array(70000).map((_, i) => i % 256);
    expect(toBase64(big)).toBe(Buffer.from(big).toString('base64'));
  });

  it('a printer that does not answer shows "Printer did not answer." with Use print window', async () => {
    setPrinter({ route: 'shop-pc' });
    stubApi({ 'POST /api/print/raw': json(502, { message: 'Printer did not answer.' }) });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(res.ok).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Printer did not answer.', 'error', expect.objectContaining({ label: 'Use print window' }));
  });

  it('no printer on the shop PC (409) says so, a missing USB printer says so', async () => {
    setPrinter({ route: 'shop-pc' });
    stubApi({ 'POST /api/print/raw': json(409, { code: 'no-shop-printer', message: 'No printer is set up on the shop PC.' }) });
    const showToast = vi.fn();
    await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(showToast).toHaveBeenCalledWith('No printer is set up on the shop PC.', 'error', expect.objectContaining({ label: 'Use print window' }));
    stubApi({ 'POST /api/print/raw': json(502, { message: 'USB printer not found on the shop PC.' }) });
    const toast2 = vi.fn();
    await printDocument({ kind: 'test', showToast: toast2, t: (k) => k });
    expect(toast2).toHaveBeenCalledWith('USB printer not found on the shop PC.', 'error', expect.objectContaining({ label: 'Use print window' }));
  });
});

describe('PRN4 owner block: printer on the shop PC', () => {
  it('is hidden on the cloud (404) and for staff (403)', async () => {
    stubApi({ '/api/admin/shop-printer': json(404, {}) });
    renderCard();
    await tick();
    expect(screen.queryByTestId('shop-printer-settings')).not.toBeInTheDocument();
    cleanup();
    stubApi({ '/api/admin/shop-printer': json(403, {}) });
    renderCard();
    await tick();
    expect(screen.queryByTestId('shop-printer-settings')).not.toBeInTheDocument();
  });

  it('on a shop PC the owner sets a network printer; a bad address shows the server message', async () => {
    const calls = stubApi({
      'GET /api/admin/shop-printer': json(200, { printerTarget: 'none', printerAddress: null, printerDevice: null }),
      'PUT /api/admin/shop-printer': (options) => {
        const body = JSON.parse(options.body);
        return body.printerAddress === '192.168.1.50:9100'
          ? json(200, body)
          : json(400, { errors: { printerAddress: ['Use a printer address on the shop network, like 192.168.1.50:9100.'] } });
      },
    });
    renderCard();
    const block = await screen.findByTestId('shop-printer-settings');
    fireEvent.change(within(block).getByLabelText(ROUTE), { target: { value: 'network' } });
    fireEvent.change(within(block).getByLabelText('Printer address'), { target: { value: '8.8.8.8:9100' } });
    fireEvent.click(within(block).getByRole('button', { name: 'Save' }));
    expect(await within(block).findByRole('alert')).toHaveTextContent('Use a printer address on the shop network, like 192.168.1.50:9100.');
    fireEvent.change(within(block).getByLabelText('Printer address'), { target: { value: '192.168.1.50:9100' } });
    fireEvent.click(within(block).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(block).queryByRole('alert')).not.toBeInTheDocument());
    const put = calls.filter((c) => c.method === 'PUT').pop();
    expect(put.body).toMatchObject({ printerTarget: 'network', printerAddress: '192.168.1.50:9100' });
  });
});
