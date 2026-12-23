// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailPriceRulesPage from './RetailPriceRulesPage';

// P6-05b (Mahesh, 15 Dec 2026): the owner's price rules page.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SOAP_WEEK = {
  id: 2, name: 'Soap week', scope: 'category', productId: null, productName: null, category: 'Soap', brand: null, kind: 'percent', price: null, percent: 8,
  startsOn: '2026-12-20', endsOn: '2026-12-27', isActive: true, state: 'later', products: 14,
};
const ATTA_DEAL = {
  id: 3, name: 'Atta deal', scope: 'product', productId: 5, productName: 'Aashirvaad Atta 5 kg', category: null, brand: null, kind: 'fixed', price: 279, percent: null,
  startsOn: null, endsOn: null, isActive: true, state: 'on', products: 1,
};
const ATTA = { id: 5, name: 'Aashirvaad Atta 5 kg', unit: 'pack', sellingPrice: 289, mrp: 310 };
const GROUPS = { categories: ['Atta', 'Soap'], brands: ['Dove', 'Lifebuoy'] };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailPriceRulesPage /></ToastProvider></I18nProvider>);

describe('Grocery price rules page', () => {
  it('lists every rule with what it is for, its price, days and state', async () => {
    const calls = mockApi({ 'GET /api/retail/price-rules': () => [200, [ATTA_DEAL, SOAP_WEEK]], 'GET /api/retail/price-rules/groups': () => [200, GROUPS] });
    show();
    const soap = await screen.findByTestId('retail-rule-2', {}, { timeout: 5000 });
    expect(soap).toHaveTextContent('Category: Soap');
    expect(soap).toHaveTextContent('14 products now');
    expect(soap).toHaveTextContent('8% off MRP');
    expect(soap).toHaveTextContent('2026-12-20 to 2026-12-27');
    expect(soap).toHaveTextContent('Starts later');
    const atta = screen.getByTestId('retail-rule-3');
    expect(atta).toHaveTextContent('Aashirvaad Atta 5 kg');
    expect(atta).toHaveTextContent('₹279.00');
    expect(atta).toHaveTextContent('Every day');
    expect(atta).toHaveTextContent('Running today');
    expect(calls[0].url).toBe('/api/retail/price-rules?all=true');
  });

  it('shows the empty message, and still works when the groups cannot be read', async () => {
    mockApi({ 'GET /api/retail/price-rules': () => [200, []] });
    show();
    expect(await screen.findByText('No price rules yet.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add price rule' })).toBeInTheDocument();
  });

  it('adds a category rule; a fixed price is offered only for one product', async () => {
    let list = [];
    const calls = mockApi({
      'GET /api/retail/price-rules': () => [200, list],
      'GET /api/retail/price-rules/groups': () => [200, GROUPS],
      'POST /api/retail/price-rules': (url, body) => { list = [{ ...SOAP_WEEK, ...body, id: 4, state: 'on' }]; return [201, list[0]]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add price rule' }, { timeout: 5000 }));
    expect(screen.getByRole('option', { name: 'A fixed price' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Rule name'), { target: { value: 'Soap week' } });
    fireEvent.change(screen.getByLabelText('Rule for'), { target: { value: 'category' } });
    expect(screen.queryByRole('option', { name: 'A fixed price' })).not.toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('#retail-rule-categories option')).toHaveLength(2));

    // Negative: no category typed, then too much off.
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Enter the category, at most 60 characters.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Soap' } });
    fireEvent.change(screen.getByLabelText('Percent off the MRP'), { target: { value: '95' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Take more than 0% and at most 90% off the MRP.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/retail/price-rules')).toBe(false);

    fireEvent.change(screen.getByLabelText('Percent off the MRP'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Soap week saved.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/price-rules').body).toEqual({
      name: 'Soap week', scope: 'category', productId: null, category: 'Soap', brand: null, kind: 'percent', price: null, percent: 8,
      startsOn: '2026-12-20', endsOn: null, isActive: true,
    });
    expect(await screen.findByTestId('retail-rule-4')).toHaveTextContent('Running today');
  });

  it('checks a fixed price against the picked product before sending (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/price-rules': () => [200, []],
      'GET /api/retail/products': () => [200, [ATTA]],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add price rule' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Rule name'), { target: { value: 'Atta deal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Find and pick the product first.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Find the product (name or code)'), { target: { value: 'atta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Aashirvaad Atta 5 kg' }));
    expect(screen.getByTestId('retail-rule-product')).toHaveTextContent('Aashirvaad Atta 5 kg');
    fireEvent.change(screen.getByLabelText('New price'), { target: { value: 'fixed' } });
    fireEvent.change(screen.getByLabelText('Price (₹, GST included)'), { target: { value: '289' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('The rule price must be below the selling price of ₹289.00. Rules only lower prices.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Price (₹, GST included)'), { target: { value: '320' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText("The rule price can't be more than the MRP of ₹310.00.")).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/retail/price-rules')).toBe(false);
  });

  it('switches a rule off and shows the server message when it refuses', async () => {
    const calls = mockApi({
      'GET /api/retail/price-rules': () => [200, [ATTA_DEAL]],
      'PUT /api/retail/price-rules/3': () => [400, { message: 'Choose a product that is on sale.' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Change Atta deal' }, { timeout: 5000 }));
    expect(screen.getByLabelText('Price (₹, GST included)')).toHaveValue('279');
    expect(screen.getByTestId('retail-rule-product')).toHaveTextContent('Aashirvaad Atta 5 kg');
    fireEvent.click(screen.getByLabelText('Rule is on'));
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('Choose a product that is on sale.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'PUT /api/retail/price-rules/3').body).toEqual({
      name: 'Atta deal', scope: 'product', productId: 5, category: null, brand: null, kind: 'fixed', price: 279, percent: null, startsOn: null, endsOn: null, isActive: false,
    });
  });

  it('shows the error state when the list cannot load, and the message when the role may not see it', async () => {
    mockApi({ 'GET /api/retail/price-rules': () => [500, {}] });
    show();
    expect(await screen.findByRole('button', { name: /try again/i }, { timeout: 5000 })).toBeInTheDocument();
    cleanup();
    mockApi({ 'GET /api/retail/price-rules': () => [403, { message: 'Grocery billing is not switched on for this shop.' }] });
    show();
    expect(await screen.findByText('Grocery billing is not switched on for this shop.', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});
