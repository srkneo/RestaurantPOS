// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailExpiryPage from './RetailExpiryPage';

// P7-04b (Mahesh, 15 Dec 2026): the owner's batches and expiry screen.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CURD = { id: 11, productId: 5, name: 'Curd 400 g', unit: 'pack', batchNo: 'C9', expiryDate: '2026-12-11', daysLeft: -4, status: 'expired', received: 10, writtenOff: 0, left: 6, value: 150, supplier: 'Shree Dairy', createdAt: '2026-12-01T05:00:00Z' };
const BREAD = { id: 12, productId: 6, name: 'Bread', unit: 'pack', batchNo: null, expiryDate: '2026-12-18', daysLeft: 3, status: 'soon', received: 4, writtenOff: 0, left: 4, value: 100, supplier: null, createdAt: '2026-12-14T05:00:00Z' };
const LIST = { today: '2026-12-15', days: 30, expired: 1, expiredValue: 150, soon: 1, soonValue: 100, batches: [CURD, BREAD] };
const BUTTER = { id: 9, name: 'Butter 100 g', localName: null, unit: 'piece' };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailExpiryPage /></ToastProvider></I18nProvider>);

describe('RetailExpiryPage', () => {
  it('lists expired and soon batches with their value and asks again with the filters', async () => {
    const calls = mockApi({ 'GET /api/retail/batches': () => [200, LIST] });
    show();
    expect(await screen.findByTestId('retail-expiry-summary', {}, { timeout: 5000 })).toHaveTextContent('Expired: 1 batches, ₹150.00 at cost');
    expect(screen.getByTestId('retail-expiry-summary')).toHaveTextContent('Expiring within 30 days: 1 batches, ₹100.00 at cost');
    const curd = screen.getByTestId('retail-expiry-row-11');
    expect(curd).toHaveTextContent('C9');
    expect(curd).toHaveTextContent('Expired, expired 4 days ago');
    expect(curd).toHaveTextContent('6 Pack');
    expect(curd).toHaveTextContent('Shree Dairy');
    expect(within(curd).queryByRole('button', { name: 'Remove batch of Curd 400 g' })).not.toBeInTheDocument();
    const bread = screen.getByTestId('retail-expiry-row-12');
    expect(bread).toHaveTextContent('Expiring soon, 3 days left');
    expect(bread).toHaveTextContent('Typed in the shop');
    expect(within(bread).getByRole('button', { name: 'Remove batch of Bread' })).toBeInTheDocument();
    expect(calls[0].url).toBe('/api/retail/batches?days=30');

    fireEvent.change(screen.getByLabelText('Expiring within'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Product or batch number'), { target: { value: 'curd' } });
    fireEvent.click(screen.getByLabelText('Show all batches with stock'));
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    await waitFor(() => expect(calls[calls.length - 1].url).toBe('/api/retail/batches?days=7&all=true&q=curd'));
  });

  it('writes off an expired batch as wastage', async () => {
    let list = LIST;
    const calls = mockApi({
      'GET /api/retail/batches': () => [200, list],
      'POST /api/retail/batches/11/write-off': () => { list = { ...LIST, expired: 0, expiredValue: 0, batches: [BREAD] }; return [200, { ...CURD, left: 0, writtenOff: 6 }]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Write off Curd 400 g' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('6 Pack left in this batch');
    expect(screen.getByLabelText('Kind of loss')).toHaveValue('expired');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Write off' }));
    expect(await screen.findByText('Curd 400 g: 6 Pack written off (Expired).')).toBeInTheDocument();
    const post = calls.find((c) => c.key === 'POST /api/retail/batches/11/write-off').body;
    expect(post).toEqual({ quantity: 6, reason: 'expired', note: null });
    await waitFor(() => expect(screen.queryByTestId('retail-expiry-row-11')).not.toBeInTheDocument());
  });

  it('refuses more than is left and shows the server message (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/batches': () => [200, LIST],
      'POST /api/retail/batches/12/write-off': () => [400, { message: 'Nothing is left of this batch. The newer stock was sold or counted after it.' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Write off Bread' }, { timeout: 5000 }));
    fireEvent.change(await screen.findByLabelText('Damaged quantity (Pack)'), { target: { value: '5' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Write off' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only 4 Pack are left in this batch.');
    expect(calls.some((c) => c.key === 'POST /api/retail/batches/12/write-off')).toBe(false);
    fireEvent.change(screen.getByLabelText('Damaged quantity (Pack)'), { target: { value: '2' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Write off' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Nothing is left of this batch.'));
  });

  it('adds a batch for stock on the shelf and removes one typed by mistake', async () => {
    let list = LIST;
    const calls = mockApi({
      'GET /api/retail/batches': () => [200, list],
      'GET /api/retail/products/code/BUT1': () => [200, BUTTER],
      'GET /api/retail/batches/product/9': () => [200, { productId: 9, name: 'Butter 100 g', unit: 'piece', onHand: 24, notInBatch: 24, batches: [] }],
      'POST /api/retail/batches': () => [201, { ...BREAD, id: 13, productId: 9, name: 'Butter 100 g', unit: 'piece', expiryDate: '2026-12-25' }],
      'DELETE /api/retail/batches/12': () => { list = { ...LIST, soon: 0, soonValue: 0, batches: [CURD] }; return [204, null]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add batch for stock on shelf' }, { timeout: 5000 }));
    fireEvent.change(await screen.findByLabelText('Barcode or short code'), { target: { value: 'BUT1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByTestId('retail-batch-product')).toHaveTextContent('Not in a batch: 24 Piece');
    expect(screen.getByLabelText('Quantity in this batch (Piece)')).toHaveValue('24');
    fireEvent.click(screen.getByRole('button', { name: 'Save batch' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Type the expiry date of this batch.');
    fireEvent.change(screen.getByLabelText('Batch number'), { target: { value: 'BT1' } });
    fireEvent.change(screen.getByLabelText('Expiry date'), { target: { value: '2026-12-25' } });
    fireEvent.change(screen.getByLabelText('Quantity in this batch (Piece)'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save batch' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/retail/batches')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /api/retail/batches').body).toEqual({ productId: 9, batchNo: 'BT1', expiryDate: '2026-12-25', quantity: 10 });

    fireEvent.click(await screen.findByRole('button', { name: 'Remove batch of Bread' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByTestId('retail-expiry-row-12')).not.toBeInTheDocument());
    expect(calls.some((c) => c.key === 'DELETE /api/retail/batches/12')).toBe(true);
  });

  it('shows the server message when the list is refused (negative)', async () => {
    mockApi({ 'GET /api/retail/batches': () => [400, { message: 'Pick 0 to 365 days.' }] });
    show();
    expect(await screen.findByText('Pick 0 to 365 days.', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});
