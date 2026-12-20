// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import MoveItemsDialog from './MoveItemsDialog';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ORDER = {
  id: 11, version: 3, tableId: 1, table: { tableNumber: '1' },
  items: [
    { id: 101, itemName: 'Chicken Tikka', quantity: 2, round: 1 },
    { id: 102, itemName: 'Masala Tea', quantity: 3, round: 2 },
  ],
};

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/orders/11') return { ok: true, status: 200, json: async () => ORDER };
    if (url === '/api/tables') return { ok: true, status: 200, json: async () => [
      { id: 1, tableNumber: '1', status: 'Occupied' },
      { id: 2, tableNumber: '2', status: 'Free' },
    ] };
    if (url === '/api/orders/11/move-items') return { ok: true, status: 200, json: async () => ({}) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const show = () => render(
  <I18nProvider>
    <ToastProvider>
      <MoveItemsDialog orderId={11} onClose={() => {}} onMoved={() => {}} />
    </ToastProvider>
  </I18nProvider>,
);

describe('MOVEUI2 select all in Move items', () => {
  it('fills full quantities for all items, clears them, and moves everything on submit', async () => {
    const calls = mockApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Some items' }, { timeout: 5000 }));
    expect(screen.getByTestId('move-clear-all')).toBeDisabled();

    fireEvent.click(screen.getByTestId('move-select-all'));
    expect(screen.getByTestId('move-qty-101')).toHaveValue(2);
    expect(screen.getByTestId('move-qty-102')).toHaveValue(3);
    expect(screen.getByTestId('move-clear-all')).toBeEnabled();

    fireEvent.click(screen.getByTestId('move-clear-all'));
    expect(screen.getByTestId('move-qty-101')).toHaveValue(0);
    expect(screen.getByTestId('move-qty-102')).toHaveValue(0);
    expect(screen.getByTestId('move-clear-all')).toBeDisabled();

    fireEvent.click(screen.getByTestId('move-select-all'));
    fireEvent.click(screen.getByTestId('move-table-2'));
    fireEvent.click(screen.getByTestId('move-confirm'));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/orders/11/move-items')).toBe(true));
    const sent = calls.find((c) => c.url === '/api/orders/11/move-items');
    expect(JSON.parse(sent.options.body)).toEqual({
      targetTableId: 2, version: 3, lines: [{ orderItemId: 101, quantity: 2 }, { orderItemId: 102, quantity: 3 }],
    });
  });

  it('has move.selectAll and move.clearAll in en, gu and hi', () => {
    for (const k of ['move.selectAll', 'move.clearAll']) {
      expect(en[k], k).toBeTruthy();
      expect(gu[k], k).toBeTruthy();
      expect(hi[k], k).toBeTruthy();
    }
  });
});
