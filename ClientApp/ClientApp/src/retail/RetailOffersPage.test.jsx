// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailOffersPage from './RetailOffersPage';

// RTL11b (Mahesh, 15 Dec 2026): the owner's offers on grocery products.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SOAP_OFFER = { id: 2, name: 'Buy 2 get 1', kind: 'buyget', productId: 7, productName: 'Lux Soap 100 g', unit: 'piece', sellingPrice: 35, buy: 2, free: 1, price: null, isActive: true };
const BISCUIT_OFFER = { id: 3, name: '3 for 75', kind: 'multi', productId: 8, productName: 'Parle-G 250 g', unit: 'piece', sellingPrice: 28, buy: 3, free: 0, price: 75, isActive: false };
const ATTA = { id: 5, name: 'Aashirvaad Atta 5 kg', unit: 'pack', sellingPrice: 289, mrp: 310 };
const SUGAR = { id: 9, name: 'Sugar loose', unit: 'kg', sellingPrice: 52, mrp: 52 };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailOffersPage /></ToastProvider></I18nProvider>);

describe('Grocery offers page', () => {
  it('lists every offer with its deal, also the switched-off ones', async () => {
    const calls = mockApi({ 'GET /api/retail/offers': () => [200, [SOAP_OFFER, BISCUIT_OFFER]] });
    show();
    expect(await screen.findByTestId('retail-offer-2', {}, { timeout: 5000 })).toHaveTextContent('Buy 2 get 1Lux Soap 100 gBuy 2 get 1 freeOn');
    expect(screen.getByTestId('retail-offer-3')).toHaveTextContent('3 for ₹75.00');
    expect(screen.getByTestId('retail-offer-3')).toHaveTextContent('Off');
    expect(calls[0].url).toBe('/api/retail/offers?all=true');
  });

  it('shows the empty message when there are no offers', async () => {
    mockApi({ 'GET /api/retail/offers': () => [200, []] });
    show();
    expect(await screen.findByText('No offers yet.', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('adds a price-for-many offer after picking a product (loose goods are not offered)', async () => {
    let list = [];
    const calls = mockApi({
      'GET /api/retail/offers': () => [200, list],
      'GET /api/retail/products': () => [200, [ATTA, SUGAR]],
      'POST /api/retail/offers': (url, body) => { list = [{ id: 4, ...body, productName: ATTA.name, unit: 'pack', sellingPrice: 289 }]; return [201, list[0]]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add offer' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Offer name'), { target: { value: '2 for 560' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save offer' }));
    expect(await screen.findByText('Find and pick the product first.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Find the product (name or code)'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Aashirvaad Atta 5 kg' }));
    expect(screen.queryByRole('button', { name: 'Pick Sugar loose' })).not.toBeInTheDocument();
    expect(screen.getByTestId('retail-offer-product')).toHaveTextContent('Aashirvaad Atta 5 kg (₹289.00 each)');
    expect(calls.find((c) => c.key === 'GET /api/retail/products').url).toBe('/api/retail/products?q=a');

    fireEvent.change(screen.getByLabelText('Kind of offer'), { target: { value: 'multi' } });
    fireEvent.change(screen.getByLabelText('Pieces together'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Price for them (₹)'), { target: { value: '578' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save offer' }));
    expect(await screen.findByText('The price for 2 must be below ₹578.00, what 2 cost now.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/retail/offers')).toBe(false);

    fireEvent.change(screen.getByLabelText('Price for them (₹)'), { target: { value: '560' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save offer' }));
    expect(await screen.findByText('2 for 560 saved.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/offers').body).toEqual({ name: '2 for 560', kind: 'multi', productId: 5, buy: 2, free: 0, price: 560, isActive: true });
    expect(await screen.findByTestId('retail-offer-4')).toHaveTextContent('2 for ₹560.00');
  });

  it('switches an offer off and shows the server message when it refuses', async () => {
    const calls = mockApi({
      'GET /api/retail/offers': () => [200, [SOAP_OFFER]],
      'PUT /api/retail/offers/2': () => [409, { message: 'Lux Soap 100 g already has an offer on. Switch that one off first.' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Change Buy 2 get 1' }, { timeout: 5000 }));
    expect(screen.getByLabelText('Customer buys (pieces)')).toHaveValue('2');
    expect(screen.getByTestId('retail-offer-product')).toHaveTextContent('Lux Soap 100 g');
    fireEvent.click(screen.getByLabelText('Offer is on'));
    fireEvent.click(screen.getByRole('button', { name: 'Save offer' }));
    expect(await screen.findByText('Lux Soap 100 g already has an offer on. Switch that one off first.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'PUT /api/retail/offers/2').body).toEqual({ name: 'Buy 2 get 1', kind: 'buyget', productId: 7, buy: 2, free: 1, price: null, isActive: false });
  });

  it('shows the error state when the list cannot load', async () => {
    mockApi({ 'GET /api/retail/offers': () => [500, {}] });
    show();
    expect(await screen.findByRole('button', { name: /try again/i }, { timeout: 5000 })).toBeInTheDocument();
  });
});
