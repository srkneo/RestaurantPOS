// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailProductsPage, { barcodeList, productBody } from './RetailProductsPage';

// RTL02 (Mahesh, 15 Dec 2026): the grocery product master screen.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ATTA = {
  id: 7, name: 'Aashirvaad Atta 5 kg', localName: 'આશીર્વાદ આટો', shortCode: 'ATTA5', hsn: '1101', gstRate: 5, mrp: 310, sellingPrice: 289,
  costPrice: 262.5, unit: 'pack', isActive: true, barcodes: ['8901030865275', 'OWN-1'], saving: 21,
};
const SALT = {
  id: 8, name: 'Tata Salt 1 kg', localName: null, shortCode: null, hsn: null, gstRate: 0, mrp: 28, sellingPrice: 28,
  costPrice: null, unit: 'pack', isActive: false, barcodes: [], saving: 0,
};

// routes: { 'GET /api/...': (url, body) => [status, body] }; the GET key has no query. Unknown routes give 404.
function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const path = url.split('?')[0];
    const key = `${options?.method ?? 'GET'} ${path}`;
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

const FORM = { name: ' Sugar 1 kg ', localName: '', shortCode: ' sug1 ', hsn: '1701', gstRate: '5', mrp: '55', sellingPrice: '52', costPrice: '', unit: 'pack', barcodes: '8906174001015\nown-9, own-9\n', isActive: true };

describe('grocery product form helpers', () => {
  it('OFFA19a the offline app has no import from a file yet (negative)', async () => {
    mockApi({ 'GET /api/retail/products': () => [200, [ATTA]] });
    window.AioDb = {};
    try {
      render(<I18nProvider><ToastProvider><RetailProductsPage /></ToastProvider></I18nProvider>);
      expect(await screen.findByText(ATTA.name)).toBeInTheDocument();
      expect(screen.queryByText('Import products from Excel or CSV')).toBeNull();
    } finally { delete window.AioDb; }
  });

  it('reads barcodes one per line or with commas, upper case, without repeats', () => {
    expect(barcodeList(' 8906174001015 \n\nown-9,OWN-9 , x1 ')).toEqual(['8906174001015', 'OWN-9', 'X1']);
    expect(barcodeList('')).toEqual([]);
  });

  it('builds the body with numbers and empty boxes as not set', () => {
    expect(productBody(FORM)).toEqual({
      body: {
        name: 'Sugar 1 kg', localName: null, category: null, brand: null, shortCode: 'sug1', plu: null, hsn: '1701', gstRate: 5, mrp: 55, sellingPrice: 52, costPrice: null,
        unit: 'pack', isActive: true, barcodes: ['8906174001015', 'OWN-9'],
      },
    });
  });

  it('sends the PLU the weighing scale uses (P6-04b)', () => {
    expect(productBody({ ...FORM, plu: ' 101 ' }).body.plu).toBe(101);
    expect(productBody({ ...FORM, plu: '' }).body.plu).toBeNull();
  });

  it('refuses a PLU that is not 1 to 99999 (negative)', () => {
    expect(productBody({ ...FORM, plu: '0' })).toEqual({ error: 'retail.products.pluBad' });
    expect(productBody({ ...FORM, plu: '123456' })).toEqual({ error: 'retail.products.pluBad' });
    expect(productBody({ ...FORM, plu: 'TOM' })).toEqual({ error: 'retail.products.pluBad' });
  });

  it('refuses a price above the MRP and words in price boxes (negative)', () => {
    expect(productBody({ ...FORM, sellingPrice: '60' })).toEqual({ error: 'retail.products.priceOverMrp' });
    expect(productBody({ ...FORM, mrp: 'fifty' })).toEqual({ error: 'retail.products.numbersOnly' });
    expect(productBody({ ...FORM, mrp: '' })).toEqual({ error: 'retail.products.numbersOnly' });
    expect(productBody({ ...FORM, costPrice: 'abc' })).toEqual({ error: 'retail.products.numbersOnly' });
  });
});

describe('Grocery products page', () => {
  it('lists products with MRP, price, saving, codes and local name', async () => {
    const calls = mockApi({ 'GET /api/retail/products': () => [200, [ATTA, SALT]] });
    show();
    const row = await screen.findByTestId('retail-product-7', {}, { timeout: 5000 });
    expect(row).toHaveTextContent('Aashirvaad Atta 5 kg');
    expect(row).toHaveTextContent('આશીર્વાદ આટો');
    expect(row).toHaveTextContent('ATTA5 · 8901030865275 +1 more');
    expect(row).toHaveTextContent('₹310.00');
    expect(row).toHaveTextContent('₹289.00 / Pack');
    expect(row).toHaveTextContent('Customer saves ₹21.00');
    expect(row).toHaveTextContent('5% · HSN 1101');
    expect(row).toHaveTextContent('On sale');
    const salt = screen.getByTestId('retail-product-8');
    expect(salt).toHaveTextContent('Not on sale');
    expect(salt).not.toHaveTextContent('Customer saves');
    expect(calls[0].url).toBe('/api/retail/products?all=true');
  });

  it('searches with a scanned barcode and says when nothing matches', async () => {
    const calls = mockApi({ 'GET /api/retail/products': (url) => [200, url.includes('q=') ? [] : [ATTA]] });
    show();
    await screen.findByTestId('retail-product-7', {}, { timeout: 5000 });
    const box = screen.getByRole('searchbox', { name: 'Search by name, short code or barcode' });
    fireEvent.change(box, { target: { value: '8901234567890' } });
    fireEvent.submit(box.closest('form'));
    expect(await screen.findByText('No product matches 8901234567890.')).toBeInTheDocument();
    // P6-04b: the page also reads the scale label settings, so only the product reads are counted.
    expect(calls.filter((c) => c.key === 'GET /api/retail/products')[1].url).toBe('/api/retail/products?all=true&q=8901234567890');
  });

  it('shows the empty message before the first product', async () => {
    mockApi({ 'GET /api/retail/products': () => [200, []] });
    show();
    expect(await screen.findByText('No products yet. Add the first one, or scan its barcode in the form.', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('adds a product with two scanned barcodes', async () => {
    const calls = mockApi({
      'GET /api/retail/products': () => [200, []],
      'POST /api/retail/products': (_url, body) => [201, { ...ATTA, id: 9, name: body.name }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add product' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Sugar 1 kg' } });
    fireEvent.change(screen.getByLabelText('Name in Gujarati or Hindi'), { target: { value: 'ખાંડ' } });
    fireEvent.change(screen.getByLabelText('MRP (₹)'), { target: { value: '55' } });
    fireEvent.change(screen.getByLabelText('Selling price (₹)'), { target: { value: '52' } });
    fireEvent.change(screen.getByLabelText('Sold by'), { target: { value: 'kg' } });
    fireEvent.change(screen.getByLabelText('Barcodes (one per line)'), { target: { value: '8906174001015\nown-9\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/retail/products')).toBe(true));
    const post = calls.find((c) => c.key === 'POST /api/retail/products');
    expect(post.body).toMatchObject({ name: 'Sugar 1 kg', localName: 'ખાંડ', mrp: 55, sellingPrice: 52, unit: 'kg', gstRate: 5, barcodes: ['8906174001015', 'OWN-9'] });
    expect(await screen.findByText('Sugar 1 kg saved.')).toBeInTheDocument();
    expect(calls.filter((c) => c.key === 'GET /api/retail/products')).toHaveLength(2);
  });

  it('does not send a price above the MRP (negative)', async () => {
    const calls = mockApi({ 'GET /api/retail/products': () => [200, []] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add product' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Sugar 1 kg' } });
    fireEvent.change(screen.getByLabelText('MRP (₹)'), { target: { value: '55' } });
    fireEvent.change(screen.getByLabelText('Selling price (₹)'), { target: { value: '58' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The selling price cannot be more than the MRP.');
    expect(calls.some((c) => c.key === 'POST /api/retail/products')).toBe(false);
  });

  it('shows the server message when a barcode is already used (negative)', async () => {
    mockApi({
      'GET /api/retail/products': () => [200, []],
      'POST /api/retail/products': () => [409, { message: 'Barcode 8906174001015 is already on Sugar 1 kg.' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add product' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Other sugar' } });
    fireEvent.change(screen.getByLabelText('MRP (₹)'), { target: { value: '55' } });
    fireEvent.change(screen.getByLabelText('Selling price (₹)'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Barcodes (one per line)'), { target: { value: '8906174001015' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Barcode 8906174001015 is already on Sugar 1 kg.');
  });

  it('edits a product with its saved values and sends a PUT', async () => {
    const calls = mockApi({
      'GET /api/retail/products': () => [200, [ATTA]],
      'PUT /api/retail/products/7': (_url, body) => [200, { ...ATTA, ...body }],
    });
    show();
    const row = await screen.findByTestId('retail-product-7', {}, { timeout: 5000 });
    fireEvent.click(row.querySelector('button'));
    expect(screen.getByLabelText('Barcodes (one per line)')).toHaveValue('8901030865275\nOWN-1');
    expect(screen.getByLabelText('Cost price (₹)')).toHaveValue('262.5');
    fireEvent.change(screen.getByLabelText('Selling price (₹)'), { target: { value: '295' } });
    fireEvent.click(screen.getByLabelText('On sale'));
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/retail/products/7')).toBe(true));
    expect(calls.find((c) => c.key === 'PUT /api/retail/products/7').body).toMatchObject({ sellingPrice: 295, isActive: false, barcodes: ['8901030865275', 'OWN-1'] });
  });

  it('shows the server message when grocery billing is off for the business (negative)', async () => {
    mockApi({ 'GET /api/retail/products': () => [403, { capability: 'retail', message: 'Grocery billing is not switched on for this business.' }] });
    show();
    expect(await screen.findByText('Grocery billing is not switched on for this business.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add product' })).toBeNull();
  });
});
