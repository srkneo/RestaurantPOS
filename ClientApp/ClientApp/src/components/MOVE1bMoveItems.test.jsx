// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import MoveItemsDialog from './MoveItemsDialog';
import { clampQty, moveBody, moveTargets, roundsOf } from './moveItems';
import { tileActions } from './tableSections';

// MOVE1b (Mahesh, 13 Dec 2026): move a KOT round or some items to another table.
const order = () => ({
  id: 11, tableId: 1, table: { id: 1, tableNumber: '1' }, version: 3, tokenNumber: 4,
  items: [
    { id: 101, itemName: 'Butter Naan', quantity: 2, round: 1 },
    { id: 102, itemName: 'Dal Fry', quantity: 1, round: 1 },
    { id: 103, itemName: 'Tea', quantity: 3, round: 2 },
  ],
});
const tables = () => [
  { id: 1, tableNumber: '1', status: 'Occupied', orderId: 11 },
  { id: 2, tableNumber: '2', status: 'Occupied', orderId: 12, section: 'Ground Floor' },
  { id: 3, tableNumber: '3', status: 'Billed', orderId: 13 },
  { id: 4, tableNumber: '4', status: 'Free' },
  { id: 5, tableNumber: '5', status: 'Paid' },
];

function mockApi({ move = { ok: true, status: 200, json: async () => ({}) } } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/orders/11') return { ok: true, status: 200, json: async () => order() };
    if (url === '/api/tables') return { ok: true, status: 200, json: async () => tables() };
    if (url === '/api/orders/11/move-items') return move;
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderDialog = (props = {}) => render(
  <I18nProvider initialLang="en"><ToastProvider>
    <MoveItemsDialog orderId={11} onClose={props.onClose ?? (() => {})} onMoved={props.onMoved} />
  </ToastProvider></I18nProvider>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('moveItems helpers', () => {
  it('lists rounds with their piece counts', () => {
    expect(roundsOf(order())).toEqual([{ round: 1, count: 3 }, { round: 2, count: 3 }]);
    expect(roundsOf(null)).toEqual([]);
  });

  it('a round pick sends the whole round', () => {
    expect(moveBody(order(), 'round', 1, {}, 4)).toEqual({ targetTableId: 4, version: 3, round: 1 });
  });

  it('a quantity cannot pass its line (negative)', () => {
    expect(clampQty('9', 2)).toBe(2);
    expect(clampQty('-1', 2)).toBe(0);
    expect(clampQty('abc', 2)).toBe(0);
    expect(moveBody(order(), 'items', null, { 101: 9 }, 4).lines).toEqual([{ orderItemId: 101, quantity: 2 }]);
  });

  it('sends nothing without a table, a known round or a quantity (negative)', () => {
    expect(moveBody(order(), 'round', 1, {}, null)).toBeNull();
    expect(moveBody(order(), 'round', 7, {}, 4)).toBeNull();
    expect(moveBody(order(), 'items', null, { 101: 0 }, 4)).toBeNull();
  });

  it('never offers the own table or a billed or paid table (negative)', () => {
    expect(moveTargets(tables(), 1).map((tb) => tb.id)).toEqual([2, 4]);
  });

  it('a running table gets the move icon for waiters too, a billed one does not (negative)', () => {
    expect(tileActions('Occupied', ['waiter']).map((a) => a.key)).toContain('move');
    expect(tileActions('Billed', ['cashier']).map((a) => a.key)).not.toContain('move');
    expect(tileActions('Occupied', ['kitchen'])).toEqual([]);
  });
});

describe('MoveItemsDialog', () => {
  it('moves the picked round to the picked table', async () => {
    const calls = mockApi();
    const onMoved = vi.fn();
    const onClose = vi.fn();
    renderDialog({ onMoved, onClose });
    fireEvent.click(await screen.findByTestId('move-round-2'));
    expect(screen.getByText('3 x Tea')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('move-table-2'));
    fireEvent.click(screen.getByTestId('move-confirm'));
    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    const sent = calls.find((c) => c.url === '/api/orders/11/move-items');
    expect(JSON.parse(sent.options.body)).toEqual({ targetTableId: 2, version: 3, round: 2 });
    expect(onClose).toHaveBeenCalled();
  });

  it('does not offer billed, paid or its own table (negative)', async () => {
    mockApi();
    renderDialog();
    await screen.findByTestId('move-table-2');
    expect(screen.getByTestId('move-table-4')).toBeInTheDocument();
    expect(screen.queryByTestId('move-table-1')).toBeNull();
    expect(screen.queryByTestId('move-table-3')).toBeNull();
    expect(screen.queryByTestId('move-table-5')).toBeNull();
  });

  it('keeps a typed quantity within the line and sends only chosen items', async () => {
    const calls = mockApi();
    renderDialog({ onMoved: () => {} });
    fireEvent.click(await screen.findByRole('button', { name: 'Some items' }));
    const naan = screen.getByTestId('move-qty-101');
    fireEvent.change(naan, { target: { value: '9' } });
    expect(naan).toHaveValue(2);
    fireEvent.click(screen.getByTestId('move-table-4'));
    fireEvent.click(screen.getByTestId('move-confirm'));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/orders/11/move-items')).toBe(true));
    const sent = calls.find((c) => c.url === '/api/orders/11/move-items');
    expect(JSON.parse(sent.options.body)).toEqual({ targetTableId: 4, version: 3, lines: [{ orderItemId: 101, quantity: 2 }] });
  });

  it('asks for a table before sending anything (negative)', async () => {
    const calls = mockApi();
    renderDialog();
    fireEvent.click(await screen.findByTestId('move-confirm'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick a round or items, and a table.');
    expect(calls.some((c) => c.url === '/api/orders/11/move-items')).toBe(false);
  });

  it('shows the server message when the move is refused (negative)', async () => {
    const onMoved = vi.fn();
    mockApi({ move: { ok: false, status: 409, json: async () => ({ message: 'Bill printed on table 2: choose another table.', code: 'billed' }) } });
    renderDialog({ onMoved });
    await screen.findByTestId('move-round-1');
    fireEvent.click(screen.getByTestId('move-table-2'));
    fireEvent.click(screen.getByTestId('move-confirm'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bill printed on table 2');
    expect(onMoved).not.toHaveBeenCalled();
  });
});
