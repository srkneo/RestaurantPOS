// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import ConnectDevice from './ConnectDevice';

const link = (path) => ({ url: `http://192.168.1.11:8080${path}`, qr: `<svg id="${path}"></svg>` });
const FOUND = { available: true, address: 'http://192.168.1.11:8080', till: link('/login'), kitchen: link('/pair'), others: [] };
const onTypeCode = vi.fn();
const show = (address, { shopPc = true, kitchen = true } = {}) => {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/licence/address') return address ? { ok: true, json: async () => address } : { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, json: async () => ({ required: shopPc }) };
  }));
  return render(<I18nProvider><ToastProvider><ConnectDevice kitchen={kitchen} onTypeCode={onTypeCode} /></ToastProvider></I18nProvider>);
};
const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Connect a device' }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); onTypeCode.mockClear(); });

describe('CONNECT1 connect a device to the shop PC', () => {
  it('shows the code of the kitchen screen first, and goes on to the 6 digits', async () => {
    show(FOUND);
    await open();
    expect(await screen.findByRole('img', { name: 'http://192.168.1.11:8080/pair' })).toBeInTheDocument();
    expect(screen.getByText('http://192.168.1.11:8080/pair')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Type the code' }));
    expect(onTypeCode).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has another code for orders and bills, with the shortest address to type', async () => {
    show({ ...FOUND, others: ['http://10.0.0.7:8080'] });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Orders and bills' }));
    expect(screen.getByRole('img', { name: 'http://192.168.1.11:8080/login' })).toBeInTheDocument();
    expect(screen.getByText('http://192.168.1.11:8080')).toBeInTheDocument();
    expect(screen.getByText('Does it not open? Try: http://10.0.0.7:8080')).toBeInTheDocument();
    fireEvent.submit(screen.getByRole('dialog'));
    expect(onTypeCode).not.toHaveBeenCalled();
  });

  it('a shop without a kitchen screen (grocery) has only orders and bills', async () => {
    show(FOUND, { kitchen: false });
    await open();
    expect(await screen.findByRole('img', { name: 'http://192.168.1.11:8080/login' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kitchen screen' })).toBeNull();
  });

  it('says what to do when the PC is in no network, and when the address cannot be read', async () => {
    show({ available: true, address: null, till: null, kitchen: null, others: [] });
    await open();
    expect(await screen.findByText(/This PC is in no network/)).toBeInTheDocument();
    cleanup();
    show(null);
    await open();
    expect(await screen.findByText(/went wrong|error/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is not there on the website', async () => {
    show(FOUND, { shopPc: false });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Connect a device' })).toBeNull();
  });
});
