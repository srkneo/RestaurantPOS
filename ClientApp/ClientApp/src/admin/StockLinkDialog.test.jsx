// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import StockLinkDialog, { stockUnitFor } from './StockLinkDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// ST5c: Sell from stock - the one stock item a menu item is sold straight from (server: ST5a3 GET/PUT /api/menu/{id}/stock-link).
const STOCK_OFF = 'Stock is not in your plan. Ask your provider to switch it on.';
const ERROR = 'Something went wrong. Please try again.';
const NONE = 'None (not taken from stock)';
const HINT_KG = 'Each sale takes exactly the amount sold from this stock item: 100 g sold takes 0.1 kg. Only stock items counted in kg are shown.';
const HINT_L = 'Each sale takes exactly the amount sold from this stock item: 500 ml sold takes 0.5 l. Only stock items counted in l are shown.';
const HINT_PCS = 'Each piece sold takes one from this stock item. Only stock items counted in pcs are shown.';
const STOCK = [
  { id: 1, name: 'Paneer', unit: 'kg', quantity: 2, lowLevel: 0, costPerUnit: null, isLow: false },
  { id: 2, name: 'Milk', unit: 'l', quantity: 10, lowLevel: 0, costPerUnit: null, isLow: false },
  { id: 3, name: 'Curd cups', unit: 'pcs', quantity: 20, lowLevel: 0, costPerUnit: null, isLow: false },
  { id: 4, name: 'Paneer block', unit: 'kg', quantity: 5, lowLevel: 0, costPerUnit: null, isLow: false },
];
const NO_LINK = { stockItemId: null, name: null, unit: null };
const PANEER_LINK = { stockItemId: 1, name: 'Paneer', unit: 'kg' };
const paneer = { id: 7, name: 'Paneer', sellUnit: 'kg' };

// answers: stock (GET /api/stock), link (GET stock-link), put (PUT stock-link), post (POST /api/stock), each [status, body]; body null = no JSON body.
function stubApi(answers = {}) {
  const fn = vi.fn(async (url, init) => {
    const method = init?.method ?? 'GET';
    let answer = [404, null];
    if (url === '/api/stock' && method === 'GET') answer = answers.stock ?? [200, STOCK];
    else if (url === '/api/stock' && method === 'POST') answer = answers.post;
    else if (url.endsWith('/stock-link') && method === 'GET') answer = answers.link ?? [200, NO_LINK];
    else if (url.endsWith('/stock-link') && method === 'PUT') answer = answers.put;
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

function show(item = paneer, onClose = () => {}) {
  return render(<I18nProvider><ToastProvider><StockLinkDialog item={item} onClose={onClose} /></ToastProvider></I18nProvider>);
}

const loaded = (name) => screen.findByRole('radio', { name }, { timeout: 5000 });

describe('Sell from stock dialog (ST5c)', () => {
  it('a kg item offers None and only the stock items counted in kg, with the saved link chosen', async () => {
    stubApi({ link: [200, PANEER_LINK] });
    show();
    expect(await loaded('Paneer')).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Paneer block' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: NONE })).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Milk' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Curd cups' })).not.toBeInTheDocument();
    expect(screen.getByText(HINT_KG)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sell Paneer from stock' })).toBeInTheDocument();
  });

  it('an item without a link has None chosen', async () => {
    stubApi();
    show();
    expect(await loaded(NONE)).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Paneer' })).not.toBeChecked();
  });

  it('a litre item offers only the stock items counted in l', async () => {
    stubApi();
    show({ id: 8, name: 'Loose milk', sellUnit: 'litre' });
    expect(await loaded('Milk')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Paneer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Curd cups' })).not.toBeInTheDocument();
    expect(screen.getByText(HINT_L)).toBeInTheDocument();
  });

  it('a piece item offers only the stock items counted in pcs', async () => {
    stubApi();
    show({ id: 9, name: 'Curd cup', sellUnit: 'piece' });
    expect(await loaded('Curd cups')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Paneer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Milk' })).not.toBeInTheDocument();
    expect(screen.getByText(HINT_PCS)).toBeInTheDocument();
  });

  it('Save link sends the chosen stock item, says so and closes', async () => {
    const fn = stubApi({ put: [200, { stockItemId: 4, name: 'Paneer block', unit: 'kg' }] });
    const onClose = vi.fn();
    show(paneer, onClose);
    fireEvent.click(await loaded('Paneer block'));
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(await screen.findByText('Paneer now takes from stock item Paneer block.')).toBeInTheDocument();
    expect(bodyOf(fn, '/api/menu/7/stock-link', 'PUT')).toEqual({ stockItemId: 4 });
    expect(onClose).toHaveBeenCalled();
  });

  it('None and Save link removes the link', async () => {
    const fn = stubApi({ link: [200, PANEER_LINK], put: [200, NO_LINK] });
    const onClose = vi.fn();
    show(paneer, onClose);
    fireEvent.click(await loaded(NONE));
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(await screen.findByText('Paneer is no longer taken from stock.')).toBeInTheDocument();
    expect(bodyOf(fn, '/api/menu/7/stock-link', 'PUT')).toEqual({ stockItemId: null });
    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    'This item already has a recipe. Remove the recipe first.',
    'Choose a stock item counted in kg.',
    "Choose a stock item from this outlet's stock list.",
  ])('the server refusal "%s" shows in the dialog, which stays open', async (message) => {
    stubApi({ put: [400, { errors: { stockItemId: [message] } }] });
    const onClose = vi.fn();
    show(paneer, onClose);
    fireEvent.click(await loaded('Paneer block'));
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a refusal without a message (wrong role, 403) shows the general error', async () => {
    stubApi({ put: [403, null] });
    const onClose = vi.fn();
    show(paneer, onClose);
    fireEvent.click(await loaded('Paneer block'));
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR);
    expect(onClose).not.toHaveBeenCalled();
  });

  // FIX8: Create stock item opens a small window for the quantity in stock now; Create and link creates and links in one go.
  it('Create stock item opens the create window; Create and link creates it with the quantity, links it and closes', async () => {
    const fn = stubApi({
      post: [201, { id: 9, name: 'Fresh paneer', unit: 'kg', quantity: 5, lowLevel: 0, costPerUnit: null, isLow: false }],
      put: [200, { stockItemId: 9, name: 'Fresh paneer', unit: 'kg' }],
    });
    const onClose = vi.fn();
    show({ id: 11, name: 'Fresh paneer', sellUnit: 'kg' }, onClose);
    await loaded('Paneer');
    fireEvent.click(screen.getByRole('button', { name: 'Create stock item' }));
    expect(await screen.findByRole('heading', { name: 'Create stock item' })).toBeInTheDocument();
    expect(screen.getByLabelText('Item')).toHaveValue('Fresh paneer');
    expect(screen.getByLabelText('Unit')).toHaveValue('kg');
    fireEvent.change(screen.getByLabelText('Quantity in stock now'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and link' }));
    expect(await screen.findByText('Stock item Fresh paneer created with 5 kg and linked to Fresh paneer.')).toBeInTheDocument();
    expect(bodyOf(fn, '/api/stock', 'POST')).toEqual({ name: 'Fresh paneer', unit: 'kg', quantity: 5, lowLevel: 0 });
    expect(bodyOf(fn, '/api/menu/11/stock-link', 'PUT')).toEqual({ stockItemId: 9 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Cancel in the create window creates nothing and goes back to the choices', async () => {
    const fn = stubApi();
    show({ id: 12, name: 'Buffalo milk', sellUnit: 'litre' });
    await loaded('Milk');
    fireEvent.click(screen.getByRole('button', { name: 'Create stock item' }));
    expect(await screen.findByRole('heading', { name: 'Create stock item' })).toBeInTheDocument();
    expect(screen.getByLabelText('Unit')).toHaveValue('l');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('radio', { name: 'Milk' })).toBeInTheDocument();
    expect(bodyOf(fn, '/api/stock', 'POST')).toBeUndefined();
    expect(bodyOf(fn, '/api/menu/12/stock-link', 'PUT')).toBeUndefined();
  });

  it('created but the link refused: back to the choices with the new stock item chosen and the message', async () => {
    stubApi({
      post: [201, { id: 10, name: 'Buffalo milk', unit: 'l', quantity: 2, lowLevel: 0, costPerUnit: null, isLow: false }],
      put: [400, { errors: { stockItemId: ['This item already has a recipe. Remove the recipe first.'] } }],
    });
    show({ id: 12, name: 'Buffalo milk', sellUnit: 'litre' });
    await loaded('Milk');
    fireEvent.click(screen.getByRole('button', { name: 'Create stock item' }));
    fireEvent.change(await screen.findByLabelText('Quantity in stock now'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and link' }));
    expect(await screen.findByRole('radio', { name: 'Buffalo milk' })).toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent('This item already has a recipe. Remove the recipe first.');
    expect(screen.queryByRole('button', { name: 'Create stock item' })).not.toBeInTheDocument();
  });

  it('Create stock item is hidden when a stock item already has that name', async () => {
    stubApi();
    show();
    await loaded('Paneer');
    expect(screen.queryByRole('button', { name: 'Create stock item' })).not.toBeInTheDocument();
  });

  it('Create stock item is hidden for the same name in other letter case', async () => {
    stubApi();
    show({ id: 13, name: 'PANEER BLOCK', sellUnit: 'kg' });
    await loaded('Paneer block');
    expect(screen.queryByRole('button', { name: 'Create stock item' })).not.toBeInTheDocument();
  });

  it('a refused Create shows the server message in the create window and links nothing', async () => {
    const fn = stubApi({ post: [400, { errors: { name: ['An item with this name is already in stock.'] } }] });
    show({ id: 14, name: 'Malai paneer', sellUnit: 'kg' });
    await loaded('Paneer');
    fireEvent.click(screen.getByRole('button', { name: 'Create stock item' }));
    fireEvent.change(await screen.findByLabelText('Quantity in stock now'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('An item with this name is already in stock.');
    expect(screen.getByRole('heading', { name: 'Create stock item' })).toBeInTheDocument();
    expect(bodyOf(fn, '/api/menu/14/stock-link', 'PUT')).toBeUndefined();
  });

  it('no stock item fits the unit: says so and still offers Create stock item', async () => {
    stubApi({ stock: [200, [STOCK[1]]] });
    show();
    expect(await screen.findByText('No stock item is counted in kg yet. Create one below or on the Stock page.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: NONE })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Create stock item' })).toBeInTheDocument();
  });

  it('stock switched off: shows the plan message, no choices, and Save link stays disabled', async () => {
    stubApi({ stock: [403, { message: STOCK_OFF, capability: 'stock' }], link: [403, { message: STOCK_OFF, capability: 'stock' }] });
    show();
    expect(await screen.findByText(STOCK_OFF, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Create stock item' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save link' })).toBeDisabled();
  });

  it('when the lists cannot be loaded: general error and Save link stays disabled', async () => {
    stubApi({ stock: [500, {}], link: [200, PANEER_LINK] });
    show();
    expect(await screen.findByText(ERROR, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Save link' })).toBeDisabled();
  });

  it('stockUnitFor follows the server rule', () => {
    expect(stockUnitFor('kg')).toBe('kg');
    expect(stockUnitFor('litre')).toBe('l');
    expect(stockUnitFor('piece')).toBe('pcs');
    expect(stockUnitFor(undefined)).toBe('pcs');
  });
});
