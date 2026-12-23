// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailProductsPage, { groupsOf, productBody } from './RetailProductsPage';

// P6-05b (Mahesh, 15 Dec 2026): products carry a category and a brand, and the list shows today's price from a price rule.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SOAP = {
  id: 7, name: 'Lifebuoy Soap 100 g', localName: null, category: 'Soap', brand: 'Lifebuoy', shortCode: 'LB1', plu: null, hsn: '3401', gstRate: 18,
  mrp: 40, sellingPrice: 38, costPrice: null, unit: 'piece', isActive: true, barcodes: [], saving: 2, todayPrice: 36.8, priceRule: 'Soap week',
};
const DOVE = { ...SOAP, id: 8, name: 'Dove Soap 75 g', category: 'soap ', brand: 'Dove', shortCode: 'DV1', todayPrice: null, priceRule: null };

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, url, body });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url, body);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailProductsPage /></ToastProvider></I18nProvider>);

describe('category, brand and today\'s price on grocery products', () => {
  it('lists each category or brand once, as first written', () => {
    expect(groupsOf([SOAP, DOVE, { name: 'Salt' }], 'category')).toEqual(['Soap']);
    expect(groupsOf([SOAP, DOVE], 'brand')).toEqual(['Dove', 'Lifebuoy']);
    expect(groupsOf([], 'brand')).toEqual([]);
    expect(groupsOf(undefined, 'brand')).toEqual([]);
  });

  it('sends the category and brand, and empty boxes as not set', () => {
    const form = { name: 'Lifebuoy Soap 100 g', localName: '', category: ' Soap ', brand: 'Lifebuoy', shortCode: '', plu: '', hsn: '', gstRate: '18', mrp: '40', sellingPrice: '38', costPrice: '', unit: 'piece', barcodes: '', isActive: true };
    expect(productBody(form).body.category).toBe('Soap');
    expect(productBody(form).body.brand).toBe('Lifebuoy');
    expect(productBody({ ...form, category: ' ', brand: '' }).body).toMatchObject({ category: null, brand: null });
  });

  it("shows today's price under the selling price only when a rule lowers it", async () => {
    mockApi({ 'GET /api/retail/products': () => [200, [SOAP, DOVE]] });
    show();
    expect(await screen.findByTestId('retail-product-today-7', {}, { timeout: 5000 })).toHaveTextContent('Today ₹36.80 (Soap week)');
    expect(screen.queryByTestId('retail-product-today-8')).not.toBeInTheDocument();
    expect(screen.getByTestId('retail-product-7')).toHaveTextContent('Lifebuoy · Soap');
  });

  it('edits the category and brand of a product and saves them', async () => {
    const calls = mockApi({
      'GET /api/retail/products': () => [200, [SOAP]],
      'PUT /api/retail/products/7': (url, body) => [200, { ...SOAP, ...body }],
    });
    show();
    await screen.findByTestId('retail-product-7', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Category')).toHaveValue('Soap');
    expect(screen.getByLabelText('Brand')).toHaveValue('Lifebuoy');
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Bath soap' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }));
    expect(await screen.findByText('Lifebuoy Soap 100 g saved.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'PUT /api/retail/products/7').body).toMatchObject({ category: 'Bath soap', brand: 'Lifebuoy' });
  });
});
