// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailProductsPage, { fillFromCatalog, withBarcode } from './RetailProductsPage';

// RTL05c (Mahesh, 15 Dec 2026): scanning a maker's barcode in the add form fills it from the shared product list.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PARLE = {
  id: 3, barcode: '8901725200107', name: 'Parle-G Biscuits 100 g', localName: 'પારલે જી બિસ્કિટ', brand: 'Parle', packSize: '100 g',
  unit: 'pack', category: 'Snacks', hsn: '1905', gstRate: 18, lastMrp: 10, mrpSeenOn: '2026-12-01',
};
const BLANK = { name: '', localName: '', shortCode: '', hsn: '', gstRate: '5', mrp: '', sellingPrice: '', costPrice: '', unit: 'piece', barcodes: '', isActive: true };

// routes: { 'GET /api/...': (url) => [status, body] }; unknown routes give 404 with an empty body.
function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const path = url.split('?')[0];
    const key = `${options?.method ?? 'GET'} ${path}`;
    calls.push({ key, url, body: options?.body ? JSON.parse(options.body) : undefined });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url);
    if (answer instanceof Error) throw answer;
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailProductsPage /></ToastProvider></I18nProvider>);

async function openAdd() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add product' }, { timeout: 5000 }));
  return screen.getByLabelText("Scan the maker's barcode");
}

describe('filling a product from the shared list', () => {
  it('fills empty boxes, takes GST and unit, adds the barcode and never fills the selling price', () => {
    const filled = fillFromCatalog({ ...BLANK, barcodes: 'own-1' }, PARLE);
    expect(filled).toEqual({
      ...BLANK, name: 'Parle-G Biscuits 100 g', localName: 'પારલે જી બિસ્કિટ', category: 'Snacks', brand: 'Parle', hsn: '1905', gstRate: '18', unit: 'pack', mrp: '10',
      barcodes: 'OWN-1\n8901725200107',
    });
    expect(filled.sellingPrice).toBe('');
  });

  it('keeps what the owner already typed and does not repeat a barcode', () => {
    const filled = fillFromCatalog({ ...BLANK, name: 'Parle G small', mrp: '11', barcodes: '8901725200107' }, { ...PARLE, localName: null, lastMrp: null });
    expect(filled.name).toBe('Parle G small');
    expect(filled.mrp).toBe('11');
    expect(filled.localName).toBe('');
    expect(filled.barcodes).toBe('8901725200107');
    expect(fillFromCatalog(BLANK, { ...PARLE, lastMrp: null }).mrp).toBe('');
  });

  it('adds a code that is not in the list to the barcodes', () => {
    expect(withBarcode({ ...BLANK, barcodes: 'own-1\n' }, '8901234000014').barcodes).toBe('OWN-1\n8901234000014');
    expect(withBarcode({ ...BLANK, barcodes: '8901234000014' }, '8901234000014').barcodes).toBe('8901234000014');
  });
});

describe('scan box in the add product form', () => {
  it('fills the form from the shared list on Enter and saves the price the owner types', async () => {
    const calls = mockApi({
      'GET /api/retail/products': () => [200, []],
      'GET /api/catalog/barcode/8901725200107': () => [200, PARLE],
      'POST /api/retail/products': () => [201, { id: 9, name: 'Parle-G Biscuits 100 g' }],
    });
    show();
    const box = await openAdd();
    fireEvent.change(box, { target: { value: ' 8901725200107 ' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(await screen.findByText(/Filled from the shared product list/, {}, { timeout: 5000 })).toHaveAttribute('role', 'status');
    expect(screen.getByLabelText('Product name')).toHaveValue('Parle-G Biscuits 100 g');
    expect(screen.getByText('Filled from the shared product list. MRP last seen on 2026-12-01: check it on the pack and type your price.')).toBeInTheDocument();
    expect(screen.getByLabelText('MRP (₹)')).toHaveValue('10');
    expect(screen.getByLabelText('Selling price (₹)')).toHaveValue('');
    expect(screen.getByLabelText('Barcodes (one per line)')).toHaveValue('8901725200107');
    expect(box).toHaveValue('');
    // Enter in the scan box looked the code up; it did not save the form.
    expect(calls.some((c) => c.key === 'POST /api/retail/products')).toBe(false);

    fireEvent.change(screen.getByLabelText('Selling price (₹)'), { target: { value: '9.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/retail/products')).toBe(true));
    const saved = calls.find((c) => c.key === 'POST /api/retail/products').body;
    expect(saved).toMatchObject({ name: 'Parle-G Biscuits 100 g', hsn: '1905', gstRate: 18, unit: 'pack', mrp: 10, sellingPrice: 9.5, barcodes: ['8901725200107'] });
  });

  it('keeps an unknown barcode and says it goes for review (negative)', async () => {
    mockApi({ 'GET /api/retail/products': () => [200, []] });
    show();
    const box = await openAdd();
    fireEvent.change(box, { target: { value: '8901234000014' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    expect(await screen.findByText(/not in the shared product list yet/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Barcodes (one per line)')).toHaveValue('8901234000014');
    expect(screen.getByLabelText('Product name')).toHaveValue('');
  });

  it('shows the server message for a code that is not a maker barcode, and a network failure (negative)', async () => {
    let fail = false;
    mockApi({
      'GET /api/retail/products': () => [200, []],
      'GET /api/catalog/barcode/12345': () => (fail ? [0, new Error('offline')] : [400, { message: 'The shared catalog has only makers\' 13-digit EAN barcodes.' }]),
    });
    show();
    const box = await openAdd();
    fireEvent.change(box, { target: { value: '12345' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByText("The shared catalog has only makers' 13-digit EAN barcodes.", {}, { timeout: 5000 })).toHaveAttribute('role', 'alert');
    expect(box).toHaveValue('12345');
    expect(screen.getByLabelText('Barcodes (one per line)')).toHaveValue('');

    fail = true;
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    expect(await screen.findByText(/network|connection|internet/i, {}, { timeout: 5000 })).toHaveAttribute('role', 'alert');
  });

  it('has no Fill button while the box is empty and no scan box when changing a product', async () => {
    const ATTA = {
      id: 7, name: 'Aashirvaad Atta 5 kg', localName: null, shortCode: null, hsn: '1101', gstRate: 5, mrp: 310, sellingPrice: 289,
      costPrice: null, unit: 'pack', isActive: true, barcodes: [], saving: 21,
    };
    mockApi({ 'GET /api/retail/products': () => [200, [ATTA]] });
    show();
    await openAdd();
    expect(screen.getByRole('button', { name: 'Fill' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }, { timeout: 5000 }));
    await waitFor(() => expect(screen.getByLabelText('Product name')).toHaveValue('Aashirvaad Atta 5 kg'));
    expect(screen.queryByTestId('retail-catalog-lookup')).toBeNull();
  });
});
