// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailStockPage, { damageMore, formatQty, quantityOf } from './RetailStockPage';

// RTL07c (Mahesh, 15 Dec 2026): the owner's grocery stock screen.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const RICE = { productId: 5, name: 'Rice 1kg', localName: 'चावल', unit: 'piece', onHand: 12, reorderLevel: 20, low: true, costPrice: 50, stockValue: 600 };
const SUGAR = { productId: 6, name: 'Loose sugar', localName: null, unit: 'kg', onHand: -1.5, reorderLevel: null, low: false, costPrice: 40, stockValue: 0 };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailStockPage /></ToastProvider></I18nProvider>);

describe('stock helpers', () => {
  it('shows kg and litre with 3 decimals and pieces as whole numbers', () => {
    expect(formatQty(1.5, 'kg')).toBe('1.500');
    expect(formatQty(2, 'litre')).toBe('2.000');
    expect(formatQty(12, 'piece')).toBe('12');
    expect(formatQty(null, 'pack')).toBe('0');
  });

  it('reads a typed quantity', () => {
    expect(quantityOf('10', 'piece', { allowZero: true })).toEqual({ value: 10 });
    expect(quantityOf(' 0 ', 'piece', { allowZero: true })).toEqual({ value: 0 });
    expect(quantityOf('1.255', 'kg')).toEqual({ value: 1.255 });
    expect(quantityOf('2.50', 'piece')).toEqual({ error: 'retail.stock.whole' });
    expect(quantityOf('', 'kg', { allowEmpty: true })).toEqual({ value: null });
  });

  it('refuses words, empty, 0 where not allowed, too many decimals and too much (negative)', () => {
    expect(quantityOf('ten', 'piece')).toEqual({ error: 'retail.stock.numbersOnly' });
    expect(quantityOf('-2', 'piece', { allowZero: true })).toEqual({ error: 'retail.stock.numbersOnly' });
    expect(quantityOf('', 'piece')).toEqual({ error: 'retail.stock.typeQuantity' });
    expect(quantityOf('0', 'piece')).toEqual({ error: 'retail.stock.range' });
    expect(quantityOf('100001', 'piece', { allowZero: true })).toEqual({ error: 'retail.stock.range0' });
    expect(quantityOf('1.2345', 'kg')).toEqual({ error: 'retail.stock.decimals' });
    expect(quantityOf('1.5', 'pack')).toEqual({ error: 'retail.stock.whole' });
  });
});

describe('Grocery stock page', () => {
  it('lists stock with the low badge, the value at cost and stock below 0 in red', async () => {
    const calls = mockApi({ 'GET /api/retail/stock': () => [200, [RICE, SUGAR]] });
    show();
    const rice = await screen.findByTestId('retail-stock-5', {}, { timeout: 5000 });
    expect(rice).toHaveTextContent('Rice 1kg');
    expect(rice).toHaveTextContent('12 Piece');
    expect(rice).toHaveTextContent('Low');
    expect(rice).toHaveTextContent('₹600.00');
    const sugar = screen.getByTestId('retail-stock-6');
    expect(sugar).toHaveTextContent('-1.500');
    expect(sugar).toHaveTextContent('Not set');
    expect(sugar).not.toHaveTextContent('Low');
    expect(within(sugar).getByText(/-1\.500/)).toHaveClass('text-danger');
    expect(screen.getByTestId('retail-stock-value')).toHaveTextContent('Stock value at cost: ₹600.00');
    expect(calls[0].url).toBe('/api/retail/stock');
  });

  it('searches and filters low stock', async () => {
    const calls = mockApi({ 'GET /api/retail/stock': (url) => [200, url.includes('low=true') ? [] : [RICE]] });
    show();
    await screen.findByTestId('retail-stock-5', {}, { timeout: 5000 });
    fireEvent.change(screen.getByLabelText('Name, barcode or short code'), { target: { value: ' rice ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/retail/stock?q=rice')).toBe(true));
    fireEvent.click(screen.getByLabelText('Only low stock'));
    expect(await screen.findByText('Nothing is low on stock right now.')).toBeInTheDocument();
    expect(calls[calls.length - 1].url).toBe('/api/retail/stock?q=rice&low=true');
  });

  it('saves a count and shows the new stock', async () => {
    const calls = mockApi({
      'GET /api/retail/stock': () => [200, [RICE]],
      'POST /api/retail/stock/5/count': (url, body) => [200, { ...RICE, onHand: body.counted }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Count Rice 1kg' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Counted on the shelf (Piece)'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: ' shelf 3 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rice 1kg: stock is now 10 Piece.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/stock/5/count').body).toEqual({ counted: 10, note: 'shelf 3' });
  });

  it('needs a reason for damage and a whole number for pieces (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/stock': () => [200, [RICE]],
      'POST /api/retail/stock/5/damage': (url, body) => [200, { ...RICE, onHand: 12 - body.quantity }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Damage of Rice 1kg' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Damaged quantity (Piece)'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pieces and packs are counted in whole numbers.');
    fireEvent.change(screen.getByLabelText('Damaged quantity (Piece)'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Say why, for example expired or broken pack.'));
    expect(calls.some((c) => c.key === 'POST /api/retail/stock/5/damage')).toBe(false);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Expired' } });
    // P7-03b: the kind of loss follows the typed reason.
    expect(screen.getByLabelText('Kind of loss')).toHaveValue('expired');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rice 1kg: 2 Piece taken out as damaged.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/stock/5/damage').body).toEqual({ quantity: 2, reason: 'expired', note: 'Expired' });
  });

  // GAP03b (Mahesh, 15 Dec 2026): damage more than the stock warns, but still saves.
  it('warns when damage is more than the stock and still saves it', async () => {
    expect(damageMore({ mode: 'damage', row: RICE }, '12')).toBe(false);
    expect(damageMore({ mode: 'damage', row: RICE }, '13')).toBe(true);
    expect(damageMore({ mode: 'damage', row: SUGAR }, '0.5')).toBe(true);
    expect(damageMore({ mode: 'count', row: RICE }, '13')).toBe(false);
    expect(damageMore({ mode: 'damage', row: RICE }, 'abc')).toBe(false);
    expect(damageMore(null, '13')).toBe(false);
    const calls = mockApi({
      'GET /api/retail/stock': () => [200, [RICE]],
      'POST /api/retail/stock/5/damage': (url, body) => [200, { ...RICE, onHand: 12 - body.quantity }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Damage of Rice 1kg' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Damaged quantity (Piece)'), { target: { value: '12' } });
    expect(screen.queryByTestId('retail-damage-more')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Damaged quantity (Piece)'), { target: { value: '15' } });
    expect(screen.getByTestId('retail-damage-more')).toHaveTextContent('This is more than the 12 Piece in stock, so stock will go below 0. Save only if the count was wrong.');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Flood' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rice 1kg: 15 Piece taken out as damaged.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/stock/5/damage').body).toEqual({ quantity: 15, reason: 'damaged', note: 'Flood' });
  });

  // P7-03b (Mahesh, 15 Dec 2026): a picked kind of loss stays, and needs no typed reason unless it is Other.
  it('keeps the kind of loss the owner picks and sends it without a note', async () => {
    const calls = mockApi({
      'GET /api/retail/stock': () => [200, [RICE]],
      'POST /api/retail/stock/5/damage': (url, body) => [200, { ...RICE, onHand: 12 - body.quantity }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Damage of Rice 1kg' }, { timeout: 5000 }));
    expect(screen.getByLabelText('Kind of loss')).toHaveValue('other');
    expect(screen.getByRole('option', { name: 'Own use' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Damaged quantity (Piece)'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Kind of loss'), { target: { value: 'lost' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Broken' } });
    expect(screen.getByLabelText('Kind of loss')).toHaveValue('lost');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rice 1kg: 1 Piece taken out as damaged.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/stock/5/damage').body).toEqual({ quantity: 1, reason: 'lost', note: null });
  });

  it('clears the reorder level with an empty box and shows a server message (negative)', async () => {
    let answer = [400, { message: 'Use at most 3 decimals for kg and litre.' }];
    const calls = mockApi({
      'GET /api/retail/stock': () => [200, [RICE]],
      'PUT /api/retail/stock/5/reorder': () => answer,
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Reorder level of Rice 1kg' }, { timeout: 5000 }));
    expect(screen.getByLabelText('Reorder level (Piece)')).toHaveValue('20');
    fireEvent.change(screen.getByLabelText('Reorder level (Piece)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Use at most 3 decimals for kg and litre.');
    expect(calls.find((c) => c.key === 'PUT /api/retail/stock/5/reorder').body).toEqual({ level: null });
    answer = [200, { ...RICE, reorderLevel: null, low: false }];
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rice 1kg: reorder level saved.')).toBeInTheDocument();
  });

  it('shows the moves of a product', async () => {
    mockApi({
      'GET /api/retail/stock': () => [200, [RICE]],
      'GET /api/retail/stock/5/moves': () => [200, [
        { id: 31, kind: 'count', quantity: -2, note: 'shelf 3', createdAt: '2026-12-15T06:00:00', createdBy: 'u-71', by: 'Asha Patel' },
        { id: 30, kind: 'purchase', quantity: 24, note: null, createdAt: '2026-12-14T06:00:00', createdBy: 'owner' },
      ]],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Moves of Rice 1kg' }, { timeout: 5000 }));
    const count = await screen.findByTestId('retail-move-31');
    expect(count).toHaveTextContent('Stock count');
    expect(count).toHaveTextContent('-2');
    expect(count).toHaveTextContent('shelf 3');
    // FIX03: the person's name, not the user id; a move with no name keeps what the server sent.
    expect(count).toHaveTextContent('Asha Patel');
    expect(count).not.toHaveTextContent('u-71');
    expect(screen.getByTestId('retail-move-30')).toHaveTextContent('owner');
    expect(screen.getByTestId('retail-move-30')).toHaveTextContent('Supplier bill');
    expect(screen.getByTestId('retail-move-30')).toHaveTextContent('+24');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('retail-move-31')).not.toBeInTheDocument());
  });

  it('shows the server message when grocery billing is not switched on (negative)', async () => {
    mockApi({ 'GET /api/retail/stock': () => [403, { message: 'Grocery billing is not switched on for this shop.' }] });
    show();
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Grocery billing is not switched on for this shop.');
    expect(screen.queryByTestId('retail-stock-value')).not.toBeInTheDocument();
  });
});
