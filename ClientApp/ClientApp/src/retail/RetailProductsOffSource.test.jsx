// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailProductsPage from './RetailProductsPage';

// P6-06c (Mahesh, 15 Dec 2026): a row of the shared product list that came from Open Food Facts names its source.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOODLES = {
  id: 4, barcode: '8900000001019', name: 'Maggi Masala Noodles 70 g', localName: null, brand: 'Maggi', packSize: '70 g',
  unit: 'pack', category: 'Noodles, sauces and ready mixes', hsn: '1902', gstRate: 5, lastMrp: null, mrpSeenOn: null, source: 'off',
};

function mockApi(item) {
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    if (key === 'GET /api/retail/products') return { ok: true, status: 200, json: async () => [] };
    if (key === `GET /api/catalog/barcode/${item.barcode}`) return { ok: true, status: 200, json: async () => item };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailProductsPage /></ToastProvider></I18nProvider>);

async function lookUp(code) {
  fireEvent.click(await screen.findByRole('button', { name: 'Add product' }, { timeout: 5000 }));
  const box = screen.getByLabelText("Scan the maker's barcode");
  fireEvent.change(box, { target: { value: code } });
  fireEvent.keyDown(box, { key: 'Enter' });
}

describe('Open Food Facts rows in the shared product list', () => {
  it('names Open Food Facts and its licence when it filled the form', async () => {
    mockApi(NOODLES);
    show();
    await lookUp('8900000001019');
    expect(await screen.findByText('Filled from the shared product list. Check the MRP on the pack and type your price. Product data from Open Food Facts (openfoodfacts.org), ODbL licence.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Product name')).toHaveValue('Maggi Masala Noodles 70 g');
  });

  it('says nothing about Open Food Facts for a row checked by the platform (negative)', async () => {
    mockApi({ ...NOODLES, source: 'shop' });
    show();
    await lookUp('8900000001019');
    expect(await screen.findByText('Filled from the shared product list. Check the MRP on the pack and type your price.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(/Open Food Facts/)).not.toBeInTheDocument();
  });
});
