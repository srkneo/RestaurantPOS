// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import MoveItemsDialog from './MoveItemsDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ORDER = {
  id: 11, version: 3, tableId: 1, table: { tableNumber: '1' },
  items: [
    { id: 101, itemName: 'Chicken Tikka', quantity: 1, round: 1 },
    { id: 102, itemName: 'Masala Tea', quantity: 1, round: 2 },
  ],
};

function stubTables(tables) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/orders/11') return { ok: true, status: 200, json: async () => ORDER };
    if (url === '/api/tables') return { ok: true, status: 200, json: async () => tables };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const show = () => render(
  <I18nProvider>
    <ToastProvider>
      <MoveItemsDialog orderId={11} onClose={() => {}} onMoved={() => {}} />
    </ToastProvider>
  </I18nProvider>,
);

describe('MOVEUI1 move items dialog layout', () => {
  it('shows Other tables heading when named sections and unnamed tables are both present', async () => {
    stubTables([
      { id: 1, tableNumber: '1', section: 'Ground', status: 'Occupied' },
      { id: 2, tableNumber: '2', section: 'Ground', status: 'Free' },
      { id: 3, tableNumber: '3', section: 'Party hall', status: 'Free' },
      { id: 4, tableNumber: '4', section: '', status: 'Free' },
      { id: 5, tableNumber: '5', section: null, status: 'Free' },
    ]);
    show();
    expect(await screen.findByRole('heading', { name: 'Ground' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Party hall' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Other tables' })).toBeInTheDocument();
    expect(screen.getByTestId('move-table-3')).toHaveClass('pos-move-tile');
    expect(screen.getByTestId('move-round-2').closest('label')).toHaveClass('selected');
  });

  it('hides section headings when no table has a section name', async () => {
    stubTables([
      { id: 1, tableNumber: '1', section: '', status: 'Occupied' },
      { id: 2, tableNumber: '2', section: '', status: 'Free' },
    ]);
    show();
    await screen.findByTestId('move-table-2', {}, { timeout: 5000 });
    expect(screen.queryByRole('heading', { name: 'Other tables' })).not.toBeInTheDocument();
  });

  it('centers table tile numbers inside compact tiles', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/components/MoveItemsDialog.css'), 'utf8');
    expect(css).toMatch(/\.pos-move-tile \{[^}]*justify-content: center;/);
    expect(css).toMatch(/\.pos-move-tiles \{[^}]*minmax\(76px, 1fr\)/);
  });
});
