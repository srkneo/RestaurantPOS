// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailWastagePage from './RetailWastagePage';

// P7-03b (Mahesh, 15 Dec 2026): the owner's grocery wastage screen.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REPORT = {
  from: '2026-12-15', to: '2026-12-15', count: 3, value: 210,
  byReason: [{ reason: 'expired', count: 1, value: 150 }, { reason: 'damaged', count: 1, value: 60 }, { reason: 'own', count: 1, value: 0 }],
  topProducts: [{ productId: 5, name: 'Amul Milk 500 ml', unit: 'pack', quantity: 6, value: 150 }, { productId: 6, name: 'Sugar loose', unit: 'kg', quantity: 1.5, value: 60 }],
  rows: [
    { id: 32, createdAt: '2026-12-15T06:30:00', productId: 6, name: 'Sugar loose', unit: 'kg', quantity: 1.5, reason: 'damaged', note: 'Bag torn', value: 60, by: 'Asha Patel' },
    { id: 31, createdAt: '2026-12-15T06:00:00', productId: 5, name: 'Amul Milk 500 ml', unit: 'pack', quantity: 6, reason: 'expired', note: null, value: 150, by: null },
  ],
};
const EMPTY = { ...REPORT, count: 0, value: 0, byReason: [], topProducts: [], rows: [] };
const MILK = { id: 5, name: 'Amul Milk 500 ml', localName: 'દૂધ', unit: 'pack' };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailWastagePage /></ToastProvider></I18nProvider>);

describe('RetailWastagePage', () => {
  it('shows today\'s write-offs by kind, by product and one by one, with a CSV', async () => {
    const calls = mockApi({ 'GET /api/retail/wastage': () => [200, REPORT] });
    show();
    expect(await screen.findByTestId('retail-waste-total', {}, { timeout: 5000 })).toHaveTextContent('Written off at cost: ₹210.00, entries: 3');
    expect(calls[0].url).toBe('/api/retail/wastage');
    const expired = screen.getByTestId('retail-waste-kind-expired');
    expect(expired).toHaveTextContent('Expired');
    expect(expired).toHaveTextContent('₹150.00');
    expect(expired).toHaveTextContent('71%');
    expect(screen.getByTestId('retail-waste-kind-own')).toHaveTextContent('Own use');
    expect(screen.queryByTestId('retail-waste-kind-lost')).not.toBeInTheDocument();
    expect(screen.getByTestId('retail-waste-top-5')).toHaveTextContent('6 Pack');
    expect(screen.getByTestId('retail-waste-top-6')).toHaveTextContent('1.500 Kg');
    const row = screen.getByTestId('retail-waste-row-32');
    expect(row).toHaveTextContent('Damaged');
    expect(row).toHaveTextContent('Bag torn');
    expect(row).toHaveTextContent('Asha Patel');
    expect(screen.getByRole('link', { name: 'Download CSV' })).toHaveAttribute('href', '/api/retail/wastage/csv?from=2026-12-15&to=2026-12-15');
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-15');
  });

  it('shows one kind for the picked days and says when nothing was written off', async () => {
    const calls = mockApi({ 'GET /api/retail/wastage': (url) => [200, url.includes('reason=lost') ? { ...EMPTY, from: '2026-12-01' } : REPORT] });
    show();
    await screen.findByTestId('retail-waste-total', {}, { timeout: 5000 });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Kind of loss to show'), { target: { value: 'lost' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByText('Nothing was written off on these days.')).toBeInTheDocument();
    expect(calls.at(-1).url).toBe('/api/retail/wastage?from=2026-12-01&to=2026-12-15&reason=lost');
    expect(screen.queryByRole('link', { name: 'Download CSV' })).not.toBeInTheDocument();
  });

  it('writes off goods by barcode with the kind of loss from the typed reason', async () => {
    let report = EMPTY;
    const calls = mockApi({
      'GET /api/retail/wastage': () => [200, report],
      'GET /api/retail/products/code/8901000000026': () => [200, MILK],
      'POST /api/retail/stock/5/damage': () => [200, { productId: 5, onHand: 10 }],
    });
    show();
    await screen.findByText('Nothing was written off on these days.', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Write off goods' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Barcode or short code'), { target: { value: '8901000000026' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find' }));
    expect(await within(dialog).findByTestId('retail-waste-product')).toHaveTextContent('Amul Milk 500 ml');
    fireEvent.change(within(dialog).getByLabelText('Damaged quantity (Pack)'), { target: { value: '4' } });
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Expired on 14 Dec' } });
    expect(within(dialog).getByLabelText('Kind of loss')).toHaveValue('expired');
    report = REPORT;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Amul Milk 500 ml: 4 Pack written off (Expired).')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/stock/5/damage').body).toEqual({ quantity: 4, reason: 'expired', note: 'Expired on 14 Dec' });
    expect(await screen.findByTestId('retail-waste-total')).toHaveTextContent('₹210.00');
  });

  it('checks the code, the quantity and the reason before saving (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/wastage': () => [200, EMPTY],
      'GET /api/retail/products/code/NOPE': () => [404, { message: 'No product has this barcode or short code.' }],
      'GET /api/retail/products/code/MILK': () => [200, MILK],
      'POST /api/retail/stock/5/damage': () => [400, { message: 'Grocery billing is not switched on for this shop.' }],
    });
    show();
    await screen.findByText('Nothing was written off on these days.', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Write off goods' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Find the product first.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent("Scan a barcode, or type the product's code."));
    fireEvent.change(within(dialog).getByLabelText('Barcode or short code'), { target: { value: 'NOPE' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('No product has this barcode or short code.'));
    fireEvent.change(within(dialog).getByLabelText('Barcode or short code'), { target: { value: 'MILK' } });
    fireEvent.keyDown(within(dialog).getByLabelText('Barcode or short code'), { key: 'Enter' });
    await within(dialog).findByTestId('retail-waste-product');
    fireEvent.change(within(dialog).getByLabelText('Damaged quantity (Pack)'), { target: { value: '1.5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Pieces and packs are counted in whole numbers.'));
    fireEvent.change(within(dialog).getByLabelText('Damaged quantity (Pack)'), { target: { value: '2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Say why, for example expired or broken pack.'));
    expect(calls.some((c) => c.key === 'POST /api/retail/stock/5/damage')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Kind of loss'), { target: { value: 'own' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Grocery billing is not switched on for this shop.'));
    expect(calls.find((c) => c.key === 'POST /api/retail/stock/5/damage').body).toEqual({ quantity: 2, reason: 'own', note: null });
  });

  it('refuses an end date before the start and shows a server message (negative)', async () => {
    const calls = mockApi({ 'GET /api/retail/wastage': () => [403, { message: 'Grocery billing is not switched on for this shop.' }] });
    show();
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Grocery billing is not switched on for this shop.');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-10' } });
    const before = calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The end date is before the start date.'));
    expect(calls.length).toBe(before);
  });
});
