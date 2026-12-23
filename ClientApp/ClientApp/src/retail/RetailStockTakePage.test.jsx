// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailStockTakePage from './RetailStockTakePage';

// P7-02b (Mahesh, 15 Dec 2026): the stock take screen: start, scan, undo, change a count, post and cancel.
const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] } };
});

const LINE = { productId: 7, name: 'Tata Salt 1 kg', localName: 'ટાટા મીઠું', unit: 'pack', counted: 8, scans: 2, before: 10, difference: -2, value: -40 };
const TAKE = {
  id: 5, number: 2, category: null, note: null, status: 'open', createdAt: '2026-12-15T05:00:00Z', createdBy: 'owner', postedAt: null,
  counted: 1, notCounted: 3, more: 0, less: 1, shortValue: 40, extraValue: 0, zeroed: 0, lines: [LINE],
};
const POSTED = { id: 4, number: 1, category: 'Dal', note: null, status: 'posted', products: 12, zeroed: 0, shortValue: 85.5, extraValue: 10, createdAt: '2026-12-01T05:00:00Z', postedAt: '2026-12-01T09:00:00Z' };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailStockTakePage /></ToastProvider></I18nProvider>);

describe('RetailStockTakePage', () => {
  it('starts a category stock take and lists earlier ones', async () => {
    let open = null;
    const calls = mockApi({
      'GET /api/retail/stock-takes/current': () => (open ? [200, open] : [204, null]),
      'GET /api/retail/stock-takes': () => [200, [POSTED]],
      'POST /api/retail/stock-takes': (url, body) => {
        open = { ...TAKE, lines: [], counted: 0, category: body.category };
        return [201, open];
      },
    });
    show();
    expect(await screen.findByTestId('retail-take-4', {}, { timeout: 5000 })).toHaveTextContent('Posted');
    expect(screen.getByTestId('retail-take-4')).toHaveTextContent('₹85.50');
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: ' Dal ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start stock take' }));
    expect(await screen.findByRole('heading', { name: 'Stock take 2: Dal' })).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/stock-takes').body).toEqual({ category: 'Dal', note: null });
    expect(screen.getByText('Nothing counted yet. Scan the first product.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Scan or type a code')).toHaveFocus());
  });

  it('adds a scan, shows the stock difference to the owner and undoes the scan', async () => {
    let lines = [];
    const calls = mockApi({
      'GET /api/retail/stock-takes/current': () => [200, { ...TAKE, lines, counted: lines.length }],
      'GET /api/retail/stock-takes': () => [200, []],
      'POST /api/retail/stock-takes/5/scan': () => {
        lines = [LINE];
        return [200, { countId: 31, productId: 7, name: 'Tata Salt 1 kg', unit: 'pack', added: 1, counted: 8 }];
      },
      'DELETE /api/retail/stock-takes/5/counts/31': () => {
        lines = [{ ...LINE, counted: 7, difference: -3, value: -60 }];
        return [200, { countId: 31, productId: 7, name: 'Tata Salt 1 kg', unit: 'pack', added: -1, counted: 7 }];
      },
    });
    show();
    const box = await screen.findByLabelText('Scan or type a code', {}, { timeout: 5000 });
    fireEvent.change(box, { target: { value: '8901058000290' } });
    fireEvent.submit(box.closest('form'));
    expect(await screen.findByTestId('retail-take-last')).toHaveTextContent('Tata Salt 1 kg: +1, counted 8');
    expect(calls.find((c) => c.key === 'POST /api/retail/stock-takes/5/scan').body).toEqual({ code: '8901058000290', quantity: null });
    const row = await screen.findByTestId('retail-take-line-7');
    expect(row).toHaveTextContent('-2');
    expect(row).toHaveTextContent('₹-40.00');
    expect(screen.getByTestId('retail-take-summary')).toHaveTextContent('1 products counted, 3 not counted yet.');
    expect(screen.getByTestId('retail-take-summary')).toHaveTextContent('short ₹40.00');
    expect(box).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByTestId('retail-take-line-7')).toHaveTextContent('-3'));
    expect(screen.queryByTestId('retail-take-last')).not.toBeInTheDocument();
  });

  it('counts blind for a cashier: no stock, no difference, no post (negative)', async () => {
    auth.value = { user: { email: 'cash@pos.local', roles: ['cashier'] } };
    const calls = mockApi({
      'GET /api/retail/stock-takes/current': () => [200, { ...TAKE, shortValue: 0, lines: [{ ...LINE, before: null, difference: null, value: null }] }],
    });
    show();
    const row = await screen.findByTestId('retail-take-line-7', {}, { timeout: 5000 });
    expect(row).toHaveTextContent('8 pack');
    expect(screen.queryByRole('columnheader', { name: 'Stock' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Difference' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Post stock take' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel stock take' })).not.toBeInTheDocument();
    expect(screen.getByTestId('retail-take-summary')).not.toHaveTextContent('short');
    expect(calls.some((c) => c.key === 'GET /api/retail/stock-takes')).toBe(false);
  });

  it('shows a message when no take is open for a cashier', async () => {
    auth.value = { user: { email: 'cash@pos.local', roles: ['cashier'] } };
    mockApi({ 'GET /api/retail/stock-takes/current': () => [204, null] });
    show();
    expect(await screen.findByText('No stock take is open. The owner or manager starts one.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start stock take' })).not.toBeInTheDocument();
  });

  it('refuses a wrong quantity and shows the server refusal (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/stock-takes/current': () => [200, TAKE],
      'GET /api/retail/stock-takes': () => [200, []],
      'POST /api/retail/stock-takes/5/scan': () => [400, { message: 'Type the kg of Sugar loose you counted, for example 0.750.' }],
    });
    show();
    const box = await screen.findByLabelText('Scan or type a code', {}, { timeout: 5000 });
    fireEvent.change(box, { target: { value: 'SUG' } });
    fireEvent.change(screen.getByLabelText('Quantity (empty for 1)'), { target: { value: '0' } });
    fireEvent.submit(box.closest('form'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Type the quantity as a number more than 0, with at most 3 decimals.');
    expect(calls.some((c) => c.key === 'POST /api/retail/stock-takes/5/scan')).toBe(false);
    fireEvent.change(screen.getByLabelText('Quantity (empty for 1)'), { target: { value: '' } });
    fireEvent.submit(box.closest('form'));
    expect(await screen.findByText('Type the kg of Sugar loose you counted, for example 0.750.')).toBeInTheDocument();
  });

  it('changes a count, then posts with uncounted products set to 0', async () => {
    let open = true;
    const calls = mockApi({
      'GET /api/retail/stock-takes/current': () => (open ? [200, TAKE] : [204, null]),
      'GET /api/retail/stock-takes': () => [200, open ? [] : [POSTED]],
      'PUT /api/retail/stock-takes/5/products/7': () => [200, { countId: 40, productId: 7, name: 'Tata Salt 1 kg', unit: 'pack', added: 1, counted: 9 }],
      'GET /api/retail/stock-takes/5/missing': () => [200, [{ productId: 9, name: 'Fortune Oil 1 l', localName: null, unit: 'pack', onHand: 4 }]],
      'POST /api/retail/stock-takes/5/post': () => {
        open = false;
        return [200, { ...TAKE, status: 'posted', counted: 1, shortValue: 640, extraValue: 0 }];
      },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Change the count of Tata Salt 1 kg' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Counted Tata Salt 1 kg (pack)'), { target: { value: '9' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save count' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.find((c) => c.key === 'PUT /api/retail/stock-takes/5/products/7').body).toEqual({ counted: 9 });

    fireEvent.click(screen.getByRole('button', { name: 'Show products not counted' }));
    expect(await screen.findByTestId('retail-take-missing')).toHaveTextContent('Fortune Oil 1 l (4 pack in stock)');

    fireEvent.click(screen.getByRole('button', { name: 'Post stock take' }));
    const post = screen.getByRole('dialog');
    expect(post).toHaveTextContent('The counts of 1 products become the stock.');
    fireEvent.click(within(post).getByLabelText('Set the 3 products nobody counted to 0'));
    fireEvent.click(within(post).getByRole('button', { name: 'Post stock take' }));
    expect(await screen.findByText('Stock take 2 posted: 1 products, short ₹640.00, extra ₹0.00.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/stock-takes/5/post').body).toEqual({ zeroUncounted: true });
    expect(await screen.findByRole('button', { name: 'Start stock take' })).toBeInTheDocument();
  });

  it('cancels an open take', async () => {
    let open = true;
    mockApi({
      'GET /api/retail/stock-takes/current': () => (open ? [200, TAKE] : [204, null]),
      'GET /api/retail/stock-takes': () => [200, []],
      'POST /api/retail/stock-takes/5/cancel': () => {
        open = false;
        return [200, { ...TAKE, status: 'cancelled' }];
      },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel stock take' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('The counts are thrown away. Stock stays as it was.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel stock take' }));
    expect(await screen.findByText('Stock take 2 cancelled. Stock stays as it was.')).toBeInTheDocument();
  });
});
