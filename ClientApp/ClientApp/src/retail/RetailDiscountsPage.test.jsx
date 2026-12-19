// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailDiscountsPage, { discountBody } from './RetailDiscountsPage';

// RTL05a (Mahesh, 15 Dec 2026): the owner's list of grocery counter discounts.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SENIOR = { id: 2, name: 'Senior citizen', percent: 5, maxAmount: 100, isActive: true };
const DAMAGED = { id: 3, name: 'Damaged pack', percent: 10, maxAmount: null, isActive: false };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailDiscountsPage /></ToastProvider></I18nProvider>);

describe('discount form helper', () => {
  it('builds the body with an empty limit as no limit', () => {
    expect(discountBody({ name: ' Staff ', percent: '10', maxAmount: '', isActive: true })).toEqual({ body: { name: 'Staff', percent: 10, maxAmount: null, isActive: true } });
    expect(discountBody({ name: 'Staff', percent: '7.5', maxAmount: '200', isActive: false }).body).toMatchObject({ percent: 7.5, maxAmount: 200, isActive: false });
  });

  it('refuses words, 0%, more than 90% and a limit of 0 (negative)', () => {
    expect(discountBody({ name: 'A', percent: 'ten', maxAmount: '', isActive: true })).toEqual({ error: 'retail.discounts.numbersOnly' });
    expect(discountBody({ name: 'A', percent: '', maxAmount: '', isActive: true })).toEqual({ error: 'retail.discounts.numbersOnly' });
    expect(discountBody({ name: 'A', percent: '0', maxAmount: '', isActive: true })).toEqual({ error: 'retail.discounts.percentRange' });
    expect(discountBody({ name: 'A', percent: '95', maxAmount: '', isActive: true })).toEqual({ error: 'retail.discounts.percentRange' });
    expect(discountBody({ name: 'A', percent: '5', maxAmount: '0', isActive: true })).toEqual({ error: 'retail.discounts.maxAbove0' });
  });
});

describe('Grocery discounts page', () => {
  it('lists every discount, also the switched-off ones, with the limit', async () => {
    const calls = mockApi({ 'GET /api/retail/discounts': () => [200, [SENIOR, DAMAGED]] });
    show();
    expect(await screen.findByTestId('retail-discount-2', {}, { timeout: 5000 })).toHaveTextContent('Senior citizen5%₹100.00On');
    expect(screen.getByTestId('retail-discount-3')).toHaveTextContent('No limit');
    expect(screen.getByTestId('retail-discount-3')).toHaveTextContent('Off');
    expect(calls[0].url).toBe('/api/retail/discounts?all=true');
  });

  it('adds a discount and changes one', async () => {
    let list = [SENIOR];
    const calls = mockApi({
      'GET /api/retail/discounts': () => [200, list],
      'POST /api/retail/discounts': (url, body) => { list = [...list, { id: 4, ...body }]; return [201, { id: 4, ...body }]; },
      'PUT /api/retail/discounts/2': (url, body) => [200, { id: 2, ...body }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add discount' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Discount name'), { target: { value: 'Staff' } });
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Largest discount (₹)'), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save discount' }));
    expect(await screen.findByText('Staff saved.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/discounts').body).toEqual({ name: 'Staff', percent: 10, maxAmount: 250, isActive: true });
    expect(await screen.findByTestId('retail-discount-4')).toHaveTextContent('Staff');

    fireEvent.click(screen.getByRole('button', { name: 'Change Senior citizen' }));
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('5');
    fireEvent.click(screen.getByLabelText('Cashiers can use it'));
    fireEvent.click(screen.getByRole('button', { name: 'Save discount' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/retail/discounts/2')).toBe(true));
    expect(calls.find((c) => c.key === 'PUT /api/retail/discounts/2').body).toEqual({ name: 'Senior citizen', percent: 5, maxAmount: 100, isActive: false });
  });

  it('checks the percent before sending and shows the server message (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/discounts': () => [200, []],
      'POST /api/retail/discounts': () => [400, { message: 'Enter a discount name of at most 60 characters.' }],
    });
    show();
    expect(await screen.findByText('No discounts yet. Add the ones your cashiers may give, like Senior citizen 5%.', {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add discount' }));
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '95' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save discount' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A discount must be more than 0% and at most 90%.');
    expect(calls.some((c) => c.key === 'POST /api/retail/discounts')).toBe(false);
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save discount' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Enter a discount name of at most 60 characters.'));
  });

  it('shows the server message when grocery billing is not switched on (negative)', async () => {
    mockApi({ 'GET /api/retail/discounts': () => [403, { message: 'Grocery billing is not switched on for this shop.' }] });
    show();
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Grocery billing is not switched on for this shop.');
    expect(screen.queryByRole('button', { name: 'Add discount' })).not.toBeInTheDocument();
  });
});
