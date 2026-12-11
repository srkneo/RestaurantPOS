// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import KitchenDisplay from './KitchenDisplay';
import { handlers } from '../test/signalr-mock';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();

function mockApi(orders, putStatus = 200) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method === 'PUT') return { ok: putStatus === 200, status: putStatus, json: async () => ({}) };
    if (url === '/api/orders') return { ok: true, json: async () => orders };
    return { ok: false, json: async () => ({}) };
  }));
  return calls;
}

function renderKitchen() {
  render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Kitchen screen', () => {
  it('shows waiting tickets with new, waiting and late labels', async () => {
    mockApi([
      { id: 1, tokenNumber: 101, tableId: 1, status: 'Received', version: 1, createdAt: minutesAgo(31), items: [{ id: 1, quantity: 2, itemName: 'Classic Burger' }] },
      { id: 2, tokenNumber: 102, tableId: 2, status: 'Received', version: 1, createdAt: minutesAgo(16), items: [] },
      { id: 3, tokenNumber: 103, tableId: 4, status: 'Received', version: 1, createdAt: minutesAgo(1), items: [] },
      { id: 4, tokenNumber: 99, tableId: 3, status: 'Ready', version: 1, createdAt: minutesAgo(30), items: [] },
    ]);
    renderKitchen();

    const late = await screen.findByRole('article', { name: 'Token 101' });
    expect(within(late).getByText(/^Very late, 31:[0-5]\d$/)).toBeInTheDocument();
    expect(within(late).getByText('2 x Classic Burger')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Token 102' })).getByText(/^Late, 16:[0-5]\d$/)).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Token 103' })).getByText(/^New, 01:[0-5]\d$/)).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Token 99' })).not.toBeInTheDocument();
    expect(screen.getByText('3 orders waiting')).toBeInTheDocument();
  });

  it('shows only the lines of the station chosen on this screen', async () => {
    localStorage.clear();
    const orders = [
      { id: 21, tokenNumber: 31, tableId: 1, status: 'Received', version: 1, createdAt: minutesAgo(2),
        items: [{ id: 1, quantity: 4, itemName: 'Butter Naan', stationId: 3, stationName: 'Tandoor' }, { id: 2, quantity: 1, itemName: 'Dal Fry' }] },
      { id: 22, tokenNumber: 32, tableId: 2, status: 'Received', version: 1, createdAt: minutesAgo(1),
        items: [{ id: 3, quantity: 1, itemName: 'Jeera Rice' }] },
    ];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/orders') return { ok: true, json: async () => orders };
      if (url === '/api/stations') return { ok: true, json: async () => [{ id: 3, name: 'Tandoor', sortOrder: 1, isActive: true }] };
      return { ok: false, json: async () => ({}) };
    }));
    renderKitchen();
    const first = await screen.findByRole('article', { name: 'Token 31' });
    expect(within(first).getByText('Tandoor')).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Station'), { target: { value: '3' } });
    expect(within(screen.getByRole('article', { name: 'Token 31' })).getByText('4 x Butter Naan')).toBeInTheDocument();
    expect(screen.queryByText('1 x Dal Fry')).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Token 32' })).not.toBeInTheDocument();
    expect(localStorage.getItem('pos.kitchenStation')).toBe('3');
    localStorage.clear();
  });

  it('marks the lines of a new round', async () => {
    mockApi([{ id: 9, tokenNumber: 40, tableId: 1, status: 'Received', version: 3, createdAt: minutesAgo(1),
      items: [{ id: 1, quantity: 2, itemName: 'Butter Naan', round: 1 }, { id: 2, quantity: 1, itemName: 'Lassi', round: 2 }] }]);
    renderKitchen();
    const ticket = await screen.findByRole('article', { name: 'Token 40' });
    expect(within(ticket).getAllByText('Round 2')).toHaveLength(1);
  });

  it('shows takeaway name and line notes', async () => {
    mockApi([{ id: 8, tokenNumber: 5, orderType: 'Takeaway', customerName: 'Ravi', status: 'Received', version: 1, createdAt: minutesAgo(0),
      items: [{ id: 1, quantity: 1, itemName: 'Fries', note: 'Jain' }] }]);
    renderKitchen();
    const ticket = await screen.findByRole('article', { name: 'Token 5' });
    expect(within(ticket).getByText('Takeaway · Ravi')).toBeInTheDocument();
    expect(within(ticket).getByText('1 x Fries')).toBeInTheDocument();
    expect(within(ticket).getByText('Jain')).toBeInTheDocument();
  });

  it('starts cooking with the order version, then marks ready', async () => {
    const calls = mockApi([{ id: 5, tokenNumber: 12, tableId: 1, status: 'Received', version: 4, createdAt: minutesAgo(2), items: [] }]);
    renderKitchen();
    const ticket = await screen.findByRole('article', { name: 'Token 12' });

    fireEvent.click(within(ticket).getByRole('button', { name: 'Start cooking' }));
    expect(await within(ticket).findByText('Cooking')).toBeInTheDocument();
    expect(within(ticket).queryByRole('button', { name: 'Start cooking' })).not.toBeInTheDocument();
    expect(JSON.parse(calls.find((c) => c.options?.method === 'PUT').options.body)).toEqual({ status: 'Preparing', version: 4 });

    fireEvent.click(within(ticket).getByRole('button', { name: 'Mark ready' }));
    await vi.waitFor(() => expect(screen.queryByRole('article', { name: 'Token 12' })).not.toBeInTheDocument());
    expect(JSON.parse(calls.filter((c) => c.options?.method === 'PUT')[1].options.body)).toEqual({ status: 'Ready', version: 5 });
  });

  it('keeps the ticket and shows an error when marking fails', async () => {
    mockApi([{ id: 6, tokenNumber: 13, tableId: 1, status: 'Received', version: 1, createdAt: minutesAgo(2), items: [] }], 500);
    renderKitchen();
    const ticket = await screen.findByRole('article', { name: 'Token 13' });

    fireEvent.click(within(ticket).getByRole('button', { name: 'Mark ready' }));

    expect(await screen.findByText('Could not mark token 13 ready. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Token 13' })).toBeInTheDocument();
  });

  it('adds, updates and removes orders live', async () => {
    mockApi([]);
    renderKitchen();
    expect(await screen.findByText('No orders waiting.')).toBeInTheDocument();

    act(() => {
      handlers.ReceiveNewOrder({ id: 7, tokenNumber: 14, tableId: 2, status: 'Received', version: 1, createdAt: minutesAgo(0), items: [{ id: 9, quantity: 1, itemName: 'Fries' }] });
    });
    expect(screen.getByText('1 x Fries')).toBeInTheDocument();

    act(() => {
      handlers.OrderUpdated({ id: 7, tokenNumber: 14, tableId: 2, status: 'Received', version: 2, createdAt: minutesAgo(0), items: [{ id: 10, quantity: 3, itemName: 'Fries' }] });
    });
    expect(screen.getByText('3 x Fries')).toBeInTheDocument();

    act(() => {
      handlers.OrderStatusChanged({ orderId: 7, tokenNumber: 14, status: 'Cancelled', version: 3 });
    });
    expect(screen.queryByRole('article', { name: 'Token 14' })).not.toBeInTheDocument();
    expect(screen.getByText('Token 14 was cancelled.')).toBeInTheDocument();
  });
});
