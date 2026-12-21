// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

// SCANFIX1 (21 Dec 2026): clearing the scan box only after fetch resolved wiped the next rapid barcode scan.
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: 'Station Road', phone: null, gstin: '24ABCDE1234F1Z5', header: null, footer: null };
const SALT = { id: 1, name: 'Salt 1 kg', localName: null, shortCode: 'SALT', unit: 'pack', mrp: 28, sellingPrice: 25, gstRate: 0, barcodes: ['8901000000019'] };
const BUTTER = { id: 2, name: 'Butter', localName: null, shortCode: 'BUTTER', unit: 'pack', mrp: 58, sellingPrice: 56, gstRate: 0, barcodes: ['8901000000026'] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SCANFIX1 rapid grocery barcode scans', () => {
  it('clears the scan box immediately on submit and keeps both items when two scans overlap', async () => {
    const resolvers = {};
    vi.stubGlobal('fetch', vi.fn((url) => {
      if (url === '/api/retail/store') return Promise.resolve({ ok: true, json: async () => STORE });
      if (url === '/api/retail/discounts') return Promise.resolve({ ok: true, json: async () => [] });
      if (url === '/api/retail/sales/held') return Promise.resolve({ ok: true, json: async () => [] });
      if (url === '/api/retail/products/code/SALT') return new Promise((resolve) => { resolvers.salt = () => resolve({ ok: true, json: async () => SALT }); });
      if (url === '/api/retail/products/code/BUTTER') return new Promise((resolve) => { resolvers.butter = () => resolve({ ok: true, json: async () => BUTTER }); });
      return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    }));

    render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);
    const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });

    fireEvent.change(box, { target: { value: 'SALT' } });
    fireEvent.submit(box.closest('form'));
    expect(box).toHaveValue('');

    fireEvent.change(box, { target: { value: 'BUTTER' } });
    fireEvent.submit(box.closest('form'));
    expect(box).toHaveValue('');

    resolvers.salt();
    resolvers.butter();

    expect(await screen.findByTestId('retail-line-1')).toHaveTextContent('Salt 1 kg');
    expect(await screen.findByTestId('retail-line-2')).toHaveTextContent('Butter');
    await waitFor(() => expect(screen.getByTestId('retail-total')).toHaveTextContent('₹81.00'));
  });

  it('does not wipe a second barcode typed while the first lookup is still in flight', async () => {
    let resolveSalt;
    vi.stubGlobal('fetch', vi.fn((url) => {
      if (url === '/api/retail/store') return Promise.resolve({ ok: true, json: async () => STORE });
      if (url === '/api/retail/discounts') return Promise.resolve({ ok: true, json: async () => [] });
      if (url === '/api/retail/sales/held') return Promise.resolve({ ok: true, json: async () => [] });
      if (url === '/api/retail/products/code/SALT') return new Promise((resolve) => { resolveSalt = () => resolve({ ok: true, json: async () => SALT }); });
      return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    }));

    render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);
    const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });

    fireEvent.change(box, { target: { value: 'SALT' } });
    fireEvent.submit(box.closest('form'));
    fireEvent.change(box, { target: { value: 'BUTTER' } });

    resolveSalt();
    expect(await screen.findByTestId('retail-line-1')).toHaveTextContent('Salt 1 kg');
    expect(box).toHaveValue('BUTTER');
  });
});
