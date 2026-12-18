// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import StockPage from './StockPage';
import { dayLabel } from './StockExpiryPanel';

const auth = vi.hoisted(() => ({ roles: ['cashier'] }));
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: auth.roles } }) }));

// EXP1b: the expiry list on the Stock page, Waste for a batch, and the expiry date and batch when stock is bought.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.roles = ['cashier'];
});

const milk = { id: 1, name: 'Milk', unit: 'l', quantity: 10, lowLevel: 0, costPerUnit: 55, isLow: false };
const paneer = { id: 2, name: 'Paneer', unit: 'kg', quantity: 3, lowLevel: 0, costPerUnit: null, isLow: false };
const EXPIRY = {
  today: '2026-12-13', days: 7,
  expired: [{ batchId: 31, stockItemId: 2, item: 'Paneer', unit: 'kg', batch: 'PN-7', expiresOn: '2026-12-11', daysLeft: -2, remaining: 1.5 }],
  expiring: [
    { batchId: 32, stockItemId: 1, item: 'Milk', unit: 'l', batch: null, expiresOn: '2026-12-13', daysLeft: 0, remaining: 4 },
    { batchId: 33, stockItemId: 1, item: 'Milk', unit: 'l', batch: 'M-2', expiresOn: '2026-12-18', daysLeft: 5, remaining: 6 },
  ],
};

const mock = ({ expiry = EXPIRY, waste = [200, { ...paneer, quantity: 1.5 }], moves = [] } = {}) => {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const call = { url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null };
    calls.push(call);
    let reply = [404, {}];
    if (url === '/api/stock') reply = [200, [milk, paneer]];
    else if (url === '/api/stock/expiry?days=7') reply = expiry === null ? [500, {}] : [200, expiry];
    else if (url === '/api/stock/batches/31/waste' && call.method === 'POST') reply = waste;
    else if (url === '/api/stock/1/moves' && call.method === 'POST') reply = [200, { ...milk, quantity: 15 }];
    else if (url === '/api/stock/1/moves') reply = [200, moves];
    const [status, body] = reply;
    return { ok: status < 300, status, json: async () => body };
  }));
  return calls;
};

const show = () => render(<I18nProvider><ToastProvider><StockPage /></ToastProvider></I18nProvider>);

describe('EXP1b expiry list on the Stock page', () => {
  it('shows expired and soon-expiring batches with what is left', async () => {
    mock();
    show();
    const panel = await screen.findByTestId('stock-expiry');
    expect(within(panel).getByText('Expired')).toBeInTheDocument();
    expect(within(panel).getByText('Expires in the next 7 days')).toBeInTheDocument();
    const lines = within(panel).getAllByTestId('stock-expiry-line');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toHaveTextContent('Paneer');
    expect(lines[0]).toHaveTextContent('PN-7');
    expect(lines[0]).toHaveTextContent('Expired 2 day(s) ago');
    expect(lines[0]).toHaveTextContent('1.5 kg left');
    expect(lines[1]).toHaveTextContent('Expires today');
    expect(lines[2]).toHaveTextContent('5 day(s) left');
    expect(lines[2]).toHaveTextContent(dayLabel('2026-12-18'));
  });

  it('records what is left of a batch as waste after a confirm, then reloads the stock and the list', async () => {
    const calls = mock();
    show();
    fireEvent.click(await screen.findByRole('button', { name: `Record Paneer ${dayLabel('2026-12-11')} as waste` }));
    expect(screen.getByText('Throw away 1.5 kg of Paneer?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Waste' }));

    expect(await screen.findByText('Paneer: 1.5 kg recorded as waste.')).toBeInTheDocument();
    expect(calls.filter((c) => c.url === '/api/stock/batches/31/waste' && c.method === 'POST')).toHaveLength(1);
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/stock').length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/stock/expiry?days=7').length).toBeGreaterThanOrEqual(2));
  });

  it('cancel on the confirm wastes nothing (negative)', async () => {
    const calls = mock();
    show();
    fireEvent.click(await screen.findByRole('button', { name: `Record Paneer ${dayLabel('2026-12-11')} as waste` }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calls.some((c) => c.url.includes('/waste'))).toBe(false);
  });

  it('shows the server reason when the batch is already used up (negative)', async () => {
    mock({ waste: [400, { errors: { batch: ['Nothing is left of this batch.'] } }] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: `Record Paneer ${dayLabel('2026-12-11')} as waste` }));
    fireEvent.click(screen.getByRole('button', { name: 'Waste' }));
    expect(await screen.findByText('Nothing is left of this batch.')).toBeInTheDocument();
  });

  it('shows nothing when no batch is due or the list cannot be loaded (negative)', async () => {
    mock({ expiry: { today: '2026-12-13', days: 7, expired: [], expiring: [] } });
    show();
    expect(await screen.findByText('10 l')).toBeInTheDocument();
    expect(screen.queryByTestId('stock-expiry')).not.toBeInTheDocument();
    cleanup();

    mock({ expiry: null });
    show();
    expect(await screen.findByText('10 l')).toBeInTheDocument();
    expect(screen.queryByTestId('stock-expiry')).not.toBeInTheDocument();
  });
});

describe('EXP1b expiry date and batch when stock is bought', () => {
  it('sends the expiry date and batch with a purchase', async () => {
    const calls = mock({ expiry: { today: '2026-12-13', days: 7, expired: [], expiring: [] } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Record for Milk' }));
    fireEvent.change(screen.getByLabelText('Quantity (l)'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Expiry date (optional)'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('Batch (optional)'), { target: { value: ' M-9 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy());
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      url: '/api/stock/1/moves', body: { kind: 'Purchase', quantity: 5, expiresOn: '2026-12-20', batch: 'M-9' },
    });
    // The list is read again, so a new batch due soon shows at once.
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/stock/expiry?days=7').length).toBeGreaterThanOrEqual(2));
  });

  it('sends no expiry date or batch for a use, and hides the boxes (negative)', async () => {
    const calls = mock({ expiry: { today: '2026-12-13', days: 7, expired: [], expiring: [] } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Record for Milk' }));
    fireEvent.change(screen.getByLabelText('Expiry date (optional)'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('What happened'), { target: { value: 'Used' } });
    expect(screen.queryByLabelText('Expiry date (optional)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Batch (optional)')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quantity (l)'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy());
    expect(calls.find((c) => c.method === 'POST').body).toMatchObject({ kind: 'Used', expiresOn: null, batch: null });
  });

  it('shows the server message under the expiry date (negative)', async () => {
    mock({ expiry: { today: '2026-12-13', days: 7, expired: [], expiring: [] } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Record for Milk' }));
    const fetchMock = vi.mocked(fetch);
    const original = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (url, options = {}) => (url === '/api/stock/1/moves' && options.method === 'POST'
      ? { ok: false, status: 400, json: async () => ({ errors: { expiresOn: ['This date is already past. Record expired stock as waste.'] } }) }
      : original(url, options)));
    fireEvent.change(screen.getByLabelText('Quantity (l)'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Expiry date (optional)'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This date is already past. Record expired stock as waste.')).toBeInTheDocument();
  });

  it('shows the batch and expiry date in the history', async () => {
    mock({
      expiry: { today: '2026-12-13', days: 7, expired: [], expiring: [] },
      moves: [{ id: 9, kind: 'Purchase', change: 5, quantityAfter: 15, note: null, at: '2026-12-13T05:00:00Z', expiresOn: '2026-12-20', batch: 'M-9' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'History of Milk' }));
    expect(await screen.findByText(`Batch M-9, expires ${dayLabel('2026-12-20')}`)).toBeInTheDocument();
  });
});
