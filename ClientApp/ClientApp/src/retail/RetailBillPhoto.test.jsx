// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailPurchasesPage from './RetailPurchasesPage';
import { joinLine, photoHead, photoLine } from './billPhoto';

// SBP1 (owner, 23 Dec 2026): the supplier's paper bill is photographed instead of typed.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ATTA = { id: 7, name: 'Atta 5kg', unit: 'pack', mrp: 310, costPrice: 250 };
const BUTTER = { id: 9, name: 'Amul Butter 100 g', unit: 'pcs', mrp: 60, costPrice: 50 };
const BILL = {
  supplier: 'Shree Traders', gstin: '24ABCDE1234F1Z5', billNo: 'ST-101', billDate: '2026-12-14', total: 3150.5, leftToday: 29,
  lines: [
    { name: 'ATTA 5KG', quantity: 10, rate: 245.5, mrp: 320, gstRate: 5, batchNo: 'B7', expiryDate: '2027-03-31', product: ATTA, choices: [] },
    { name: 'AML BTR 100G', quantity: 12, rate: 48, mrp: null, gstRate: null, batchNo: null, expiryDate: null, product: null, choices: [{ id: 9, name: 'Amul Butter 100 g' }] },
    { name: 'Poly bags', quantity: 1, rate: 30, mrp: null, gstRate: null, batchNo: null, expiryDate: null, product: null, choices: [] },
  ],
};

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    calls.push({ key, url, body: options?.body });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

async function open(routes) {
  const calls = mockApi({ 'GET /api/retail/purchases': () => [200, []], ...routes });
  render(<I18nProvider initialLang="en"><ToastProvider><RetailPurchasesPage /></ToastProvider></I18nProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter supplier bill' }));
  return calls;
}

const photo = (name = 'bill.jpg') => new File(['x'], name, { type: 'image/jpeg' });
const choose = (files) => fireEvent.change(document.querySelector('input[type=file]'), { target: { files } });

describe('bill photo helpers', () => {
  const line = { productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: '1', costPrice: '250', mrp: '310' };

  it('puts what the photo says on the line and keeps the rest', () => {
    expect(photoLine(line, BILL.lines[0])).toEqual({ ...line, quantity: '10', costPrice: '245.5', mrp: '320', gstRate: '5', batchNo: 'B7', expiryDate: '2027-03-31' });
    expect(photoLine(line, BILL.lines[1])).toEqual({ ...line, quantity: '12', costPrice: '48' });
  });

  it('makes one line of a product that is on the bill twice', () => {
    const first = { ...line, quantity: '10', costPrice: '100' };
    expect(joinLine([first], { ...line, quantity: '2', costPrice: '40' })).toEqual([{ ...first, quantity: '12', costPrice: '90' }]);
    expect(joinLine([first], { ...line, productId: 8 })).toHaveLength(2);
    expect(joinLine([first], { ...line, quantity: '', costPrice: 'abc' })).toEqual([first]);
  });

  it('keeps what was typed when the photo does not show it', () => {
    const form = { supplier: 'Typed', billNo: 'T-1', billDate: '2026-12-20', note: 'n' };
    expect(photoHead(form, { supplier: null, billNo: null, billDate: null, gstin: null, lines: [] })).toEqual(form);
    expect(photoHead(form, BILL)).toEqual({ supplier: 'Shree Traders', billNo: 'ST-101', billDate: '2026-12-14', note: 'n', supplierGstin: '24ABCDE1234F1Z5', hasGst: true });
  });
});

describe('Supplier bill from a photo', () => {
  it('fills the form, asks for a name it does not know and remembers the answer', async () => {
    const calls = await open({
      'POST /api/retail/purchases/photo': () => [200, BILL],
      'GET /api/retail/products/9': () => [200, BUTTER],
      'POST /api/retail/purchases/photo/names': () => [204, null],
    });
    choose([photo(), photo('page2.jpg')]);

    expect(await screen.findByText(/^Products filled in below: 1\..*₹3150\.50 in all/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/purchases/photo').body.getAll('photos')).toHaveLength(2);
    expect(screen.getByLabelText('Supplier')).toHaveValue('Shree Traders');
    expect(screen.getByLabelText('Bill number')).toHaveValue('ST-101');
    expect(screen.getByLabelText('Bill date')).toHaveValue('2026-12-14');
    expect(screen.getByLabelText('Quantity of Atta 5kg')).toHaveValue('10');
    expect(screen.getByLabelText('Cost price of Atta 5kg')).toHaveValue('245.5');

    expect(screen.getAllByTestId('retail-photo-ask')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Amul Butter 100 g' }));
    expect(await screen.findByLabelText('Quantity of Amul Butter 100 g')).toHaveValue('12');
    await waitFor(() => expect(calls.some((c) => c.key.endsWith('/photo/names'))).toBe(true));
    expect(JSON.parse(calls.find((c) => c.key.endsWith('/photo/names')).body)).toEqual({ names: [{ name: 'AML BTR 100G', productId: 9 }] });

    fireEvent.click(screen.getByRole('button', { name: 'Skip Poly bags' }));
    expect(screen.queryByTestId('retail-photo-ask')).toBeNull();
    // Nothing is saved by the photo.
    expect(calls.some((c) => c.key === 'POST /api/retail/purchases')).toBe(false);
  });

  it('finds another product by name, and says so when there is none (negative)', async () => {
    let found = [];
    await open({ 'POST /api/retail/purchases/photo': () => [200, { ...BILL, lines: [BILL.lines[2]] }], 'GET /api/retail/products': () => [200, found] });
    choose([photo()]);
    const box = await screen.findByLabelText('Find the product for Poly bags');
    fireEvent.change(box, { target: { value: 'butter' } });
    fireEvent.submit(box);
    expect(await screen.findByText('No product found.')).toBeInTheDocument();
    found = [BUTTER];
    fireEvent.submit(box);
    expect(await screen.findByRole('button', { name: 'Amul Butter 100 g' })).toBeInTheDocument();
  });

  it('refuses too many photos before sending, and tells when it is not switched on (negative)', async () => {
    const calls = await open({ 'POST /api/retail/purchases/photo': () => [503, { message: 'no key' }] });
    choose([1, 2, 3, 4, 5].map((n) => photo(`${n}.jpg`)));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose at most 4 photos of one bill.');
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
    choose([photo()]);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Reading a bill from photos is not switched on yet.'));
  });

  it('shows the reason when the photos can not be read (negative)', async () => {
    await open({ 'POST /api/retail/purchases/photo': () => [422, { message: 'No products were found on these photos.' }] });
    choose([photo()]);
    expect(await screen.findByRole('alert')).toHaveTextContent('No products were found on these photos.');
    expect(screen.getByLabelText('Supplier')).toHaveValue('');
  });
});
