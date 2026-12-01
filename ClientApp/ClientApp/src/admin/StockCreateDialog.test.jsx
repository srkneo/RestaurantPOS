// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import StockCreateDialog from './StockCreateDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// FIX8: the small window behind Create stock item in Sell from stock (POST /api/stock with the opening quantity, then PUT stock-link).
const STOCK_OFF = 'Stock is not in your plan. Ask your provider to switch it on.';
const ERROR = 'Something went wrong. Please try again.';
const NO_QTY = 'Enter a quantity.';
const BAD_QTY = 'Enter a quantity from 0 up to 10,00,000.';
const BAD_LOW = 'Enter a low level from 0 up to 10,00,000.';
const RECIPE = 'This item already has a recipe. Remove the recipe first.';
const ghee = { id: 21, name: 'Ghee', sellUnit: 'kg' };
const milk = { id: 22, name: 'Buffalo milk', sellUnit: 'litre' };
const GHEE_STOCK = { id: 30, name: 'Ghee', unit: 'kg', quantity: 5, lowLevel: 0, costPerUnit: null, isLow: false };
const MILK_STOCK = { id: 31, name: 'Buffalo milk', unit: 'l', quantity: 2.125, lowLevel: 1, costPerUnit: null, isLow: false };

// answers: post (POST /api/stock), put (PUT stock-link), each [status, body]; body null = no JSON body.
function stubApi(answers = {}) {
  const fn = vi.fn(async (url, init) => {
    const method = init?.method ?? 'GET';
    let answer = [404, null];
    if (url === '/api/stock' && method === 'POST') answer = answers.post ?? [201, GHEE_STOCK];
    else if (url.endsWith('/stock-link') && method === 'PUT') answer = answers.put ?? [200, { stockItemId: 30, name: 'Ghee', unit: 'kg' }];
    const [status, body] = answer;
    return {
      ok: status < 300,
      status,
      headers: { get: () => null },
      json: async () => {
        if (body === null) throw new Error('no body');
        return body;
      },
    };
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function bodyOf(fn, url, method) {
  const call = fn.mock.calls.find(([u, init]) => u === url && (init?.method ?? 'GET') === method);
  return call ? JSON.parse(call[1].body) : undefined;
}

function indexOf(fn, url, method) {
  return fn.mock.calls.findIndex(([u, init]) => u === url && (init?.method ?? 'GET') === method);
}

function show(item = ghee, unit = 'kg') {
  const handlers = { onCancel: vi.fn(), onLinked: vi.fn(), onCreatedNotLinked: vi.fn() };
  render(
    <I18nProvider>
      <ToastProvider>
        <StockCreateDialog item={item} unit={unit} onCancel={handlers.onCancel} onLinked={handlers.onLinked} onCreatedNotLinked={handlers.onCreatedNotLinked} />
      </ToastProvider>
    </I18nProvider>,
  );
  return handlers;
}

const opened = () => screen.findByRole('heading', { name: 'Create stock item' }, { timeout: 5000 });
const typeIn = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const createAndLink = () => fireEvent.click(screen.getByRole('button', { name: 'Create and link' }));

describe('StockCreateDialog', () => {
  it('opens with the menu item name and unit filled in and fixed, quantity and warn level empty', async () => {
    stubApi();
    show();
    expect(await opened()).toBeInTheDocument();
    expect(screen.getByLabelText('Item')).toHaveValue('Ghee');
    expect(screen.getByLabelText('Item')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Unit')).toHaveValue('kg');
    expect(screen.getByLabelText('Unit')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Quantity in stock now')).toHaveValue('');
    expect(screen.getByLabelText('Warn when at or below')).toHaveValue('');
  });

  it('an empty quantity is refused and nothing is sent', async () => {
    const fn = stubApi();
    show();
    await opened();
    createAndLink();
    expect(await screen.findByText(NO_QTY)).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it('letters as quantity are refused and nothing is sent', async () => {
    const fn = stubApi();
    show();
    await opened();
    typeIn('Quantity in stock now', 'abc');
    createAndLink();
    expect(await screen.findByText(NO_QTY)).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it('a negative quantity is refused with the Add stock item message and nothing is sent', async () => {
    const fn = stubApi();
    show();
    await opened();
    typeIn('Quantity in stock now', '-1');
    createAndLink();
    expect(await screen.findByText(BAD_QTY)).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it('a quantity above 10,00,000 is refused and nothing is sent', async () => {
    const fn = stubApi();
    show();
    await opened();
    typeIn('Quantity in stock now', '1000001');
    createAndLink();
    expect(await screen.findByText(BAD_QTY)).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it('a negative warn level is refused and nothing is sent', async () => {
    const fn = stubApi();
    show();
    await opened();
    typeIn('Quantity in stock now', '5');
    typeIn('Warn when at or below', '-2');
    createAndLink();
    expect(await screen.findByText(BAD_LOW)).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it('Create and link creates the stock item with the quantity, then links it, says so and calls onLinked', async () => {
    const fn = stubApi();
    const { onLinked, onCreatedNotLinked } = show();
    await opened();
    typeIn('Quantity in stock now', '5');
    createAndLink();
    expect(await screen.findByText('Stock item Ghee created with 5 kg and linked to Ghee.')).toBeInTheDocument();
    expect(bodyOf(fn, '/api/stock', 'POST')).toEqual({ name: 'Ghee', unit: 'kg', quantity: 5, lowLevel: 0 });
    expect(bodyOf(fn, '/api/menu/21/stock-link', 'PUT')).toEqual({ stockItemId: 30 });
    expect(indexOf(fn, '/api/stock', 'POST')).toBeLessThan(indexOf(fn, '/api/menu/21/stock-link', 'PUT'));
    expect(onLinked).toHaveBeenCalledTimes(1);
    expect(onCreatedNotLinked).not.toHaveBeenCalled();
  });

  it('a litre item sends 3 decimals and the warn level', async () => {
    const fn = stubApi({ post: [201, MILK_STOCK], put: [200, { stockItemId: 31, name: 'Buffalo milk', unit: 'l' }] });
    const { onLinked } = show(milk, 'l');
    await opened();
    expect(screen.getByLabelText('Unit')).toHaveValue('l');
    typeIn('Quantity in stock now', '2.125');
    typeIn('Warn when at or below', '1');
    createAndLink();
    expect(await screen.findByText('Stock item Buffalo milk created with 2.125 l and linked to Buffalo milk.')).toBeInTheDocument();
    expect(bodyOf(fn, '/api/stock', 'POST')).toEqual({ name: 'Buffalo milk', unit: 'l', quantity: 2.125, lowLevel: 1 });
    expect(bodyOf(fn, '/api/menu/22/stock-link', 'PUT')).toEqual({ stockItemId: 31 });
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it('Cancel creates nothing', async () => {
    const fn = stubApi();
    const { onCancel } = show();
    await opened();
    typeIn('Quantity in stock now', '5');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(fn).not.toHaveBeenCalled();
  });

  it('the X in the corner creates nothing', async () => {
    const fn = stubApi();
    const { onCancel } = show();
    await opened();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(fn).not.toHaveBeenCalled();
  });

  it('Esc creates nothing', async () => {
    const fn = stubApi();
    const { onCancel } = show();
    await opened();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(fn).not.toHaveBeenCalled();
  });

  it('a refused create (name already in stock) shows the message and does not link', async () => {
    const fn = stubApi({ post: [400, { errors: { name: ['An item with this name is already in stock.'] } }] });
    const { onLinked, onCreatedNotLinked } = show();
    await opened();
    typeIn('Quantity in stock now', '1');
    createAndLink();
    expect(await screen.findByRole('alert')).toHaveTextContent('An item with this name is already in stock.');
    expect(bodyOf(fn, '/api/menu/21/stock-link', 'PUT')).toBeUndefined();
    expect(onLinked).not.toHaveBeenCalled();
    expect(onCreatedNotLinked).not.toHaveBeenCalled();
  });

  it('stock switched off: the plan message shows and nothing is linked', async () => {
    const fn = stubApi({ post: [403, { message: STOCK_OFF }] });
    const { onLinked } = show();
    await opened();
    typeIn('Quantity in stock now', '1');
    createAndLink();
    expect(await screen.findByRole('alert')).toHaveTextContent(STOCK_OFF);
    expect(bodyOf(fn, '/api/menu/21/stock-link', 'PUT')).toBeUndefined();
    expect(onLinked).not.toHaveBeenCalled();
  });

  it('a refusal without a body (wrong role, 403) shows the general error', async () => {
    stubApi({ post: [403, null] });
    show();
    await opened();
    typeIn('Quantity in stock now', '1');
    createAndLink();
    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR);
  });

  it('created but the link refused: onCreatedNotLinked gets the new stock item and the message', async () => {
    stubApi({ put: [400, { errors: { stockItemId: [RECIPE] } }] });
    const { onLinked, onCreatedNotLinked } = show();
    await opened();
    typeIn('Quantity in stock now', '5');
    createAndLink();
    await waitFor(() => expect(onCreatedNotLinked).toHaveBeenCalledWith(GHEE_STOCK, RECIPE));
    expect(onLinked).not.toHaveBeenCalled();
  });

  it('no connection: says so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    show();
    await opened();
    typeIn('Quantity in stock now', '5');
    createAndLink();
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection. Check the network and try again.');
  });
});
