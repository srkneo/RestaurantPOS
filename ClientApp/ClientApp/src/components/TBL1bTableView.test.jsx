// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { handlers } from '../test/signalr-mock';
import TableViewPage from './TableViewPage';
import { groupTables, tileActions, TILE_ACTIONS } from './tableSections';

// TBL1b (Mahesh, 13 Dec 2026): the table view, grouped by floor or section, with minutes, amount and small icons.
vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: { email: 'c@pos.local', roles: ['cashier'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const tenMinutesAgo = () => new Date(Date.now() - 10 * 60000).toISOString();
const board = () => [
  { id: 1, tableNumber: 'G1', status: 'Occupied', orderId: 11, tokenNumber: 4, orderVersion: 2, since: tenMinutesAgo(), section: 'Ground Floor', amount: 1368 },
  { id: 2, tableNumber: 'G2', status: 'Free', orderId: null, tokenNumber: null, orderVersion: null, since: null, section: 'Ground Floor', amount: null },
  { id: 3, tableNumber: 'P1', status: 'Billed', orderId: 12, tokenNumber: 5, orderVersion: 1, since: tenMinutesAgo(), section: 'Party Hall', amount: 525.5 },
  { id: 4, tableNumber: 'B1', status: 'Paid', orderId: null, tokenNumber: 6, orderVersion: null, since: tenMinutesAgo(), section: 'ground floor', amount: null },
  { id: 5, tableNumber: '9', status: 'Free', orderId: null, tokenNumber: null, orderVersion: null, since: null, section: null, amount: null },
];

function mockApi({ tables = board(), tablesStatus = 200, order } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/tables') {
      if (tablesStatus === 403) return { ok: false, status: 403, json: async () => ({ message: 'Tables are not in your plan.' }) };
      if (tablesStatus !== 200) return { ok: false, status: tablesStatus, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => tables };
    }
    if (url === '/api/orders/11') {
      return order ?? { ok: true, status: 200, json: async () => ({ id: 11, tokenNumber: 4, items: [{ id: 1, itemName: 'Paneer Tikka', quantity: 2, unitPrice: 250 }] }) };
    }
    if (url === '/api/tables/4/clear') return { ok: true, status: 200, json: async () => ({}) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname + location.search}</div>;
}

const renderPage = () => render(
  <MemoryRouter initialEntries={['/tables']}>
    <I18nProvider initialLang="en"><ToastProvider>
      <Routes>
        <Route path="/tables" element={<TableViewPage />} />
        <Route path="/pos" element={<Where />} />
      </Routes>
    </ToastProvider></I18nProvider>
  </MemoryRouter>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'c@pos.local', roles: ['cashier'] } };
});

describe('groupTables', () => {
  it('groups by section ignoring capitals and spaces, keeps the first order, and puts tables with no section last', () => {
    const groups = groupTables(board());
    expect(groups.map((g) => g.name)).toEqual(['Ground Floor', 'Party Hall', '']);
    expect(groups[0].tables.map((tb) => tb.tableNumber)).toEqual(['G1', 'G2', 'B1']);
    expect(groups[2].tables.map((tb) => tb.tableNumber)).toEqual(['9']);
  });

  it('gives no groups for no tables, and one unnamed group when no table has a section', () => {
    expect(groupTables([])).toEqual([]);
    expect(groupTables(undefined)).toEqual([]);
    const one = groupTables([{ id: 1, tableNumber: '1', section: '   ' }, { id: 2, tableNumber: '2' }]);
    expect(one).toHaveLength(1);
    expect(one[0].name).toBe('');
  });
});

describe('tileActions', () => {
  it('a cashier sees the order and prints the bill of a running table, and takes payment once it is printed', () => {
    expect(tileActions('Occupied', ['cashier']).map((a) => a.key)).toEqual(['view', 'print', 'move']);
    expect(tileActions('Billed', ['cashier']).map((a) => a.key)).toEqual(['view', 'pay', 'settle']);
    expect(tileActions('Paid', ['cashier']).map((a) => a.key)).toEqual(['left']);
    expect(tileActions('Free', ['admin'])).toEqual([]);
  });

  it('a waiter gets no print or payment icon (negative)', () => {
    expect(tileActions('Occupied', ['waiter']).map((a) => a.key)).toEqual(['view', 'move']);
    expect(tileActions('Billed', ['waiter']).map((a) => a.key)).toEqual(['view']);
    expect(tileActions('Occupied', ['kitchen'])).toEqual([]);
    expect(tileActions('Occupied', undefined)).toEqual([]);
  });

  it('every icon has words and a known state', () => {
    for (const a of TILE_ACTIONS) {
      expect(a.label).toMatch(/^[a-z][A-Za-z]*\.[A-Za-z]+$/);
      expect(a.roles.length).toBeGreaterThan(0);
      for (const s of a.when) expect(['Free', 'Occupied', 'Billed', 'Paid']).toContain(s);
    }
  });
});

describe('Table view page', () => {
  it('shows each section with its tables, minutes and amount, and the colour legend', async () => {
    mockApi();
    renderPage();
    const ground = await screen.findByRole('region', { name: 'Ground Floor' }, { timeout: 5000 });
    expect(within(ground).getByRole('heading', { name: 'Ground Floor' })).toBeInTheDocument();
    const g1 = within(ground).getByRole('button', { name: 'Open table G1' });
    expect(g1).toHaveTextContent('10 min');
    expect(g1).toHaveTextContent('₹1368.00');
    expect(g1).toHaveClass('pos-tile-occupied');
    expect(within(ground).getByRole('button', { name: 'Open table B1' })).toHaveClass('pos-tile-paid');
    const party = screen.getByRole('region', { name: 'Party Hall' });
    expect(within(party).getByRole('button', { name: 'Open table P1' })).toHaveTextContent('₹525.50');
    expect(screen.getByRole('heading', { name: 'Other tables' })).toBeInTheDocument();
    const legend = screen.getByRole('list', { name: 'Table colours' });
    for (const word of ['Free', 'Running', 'Bill printed', 'Paid']) expect(within(legend).getByText(word)).toBeInTheDocument();
  });

  it('a free table shows no minutes and no amount (negative)', async () => {
    mockApi();
    renderPage();
    const g2 = await screen.findByRole('button', { name: 'Open table G2' }, { timeout: 5000 });
    expect(g2).toHaveTextContent(/^G2$/);
    expect(screen.queryByRole('button', { name: 'See order of table G2' })).not.toBeInTheDocument();
  });

  it('shows no section headings when no table has a section', async () => {
    mockApi({ tables: [{ id: 7, tableNumber: '7', status: 'Free', section: null }] });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Open table 7' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('tapping a table opens the POS with that table, and Pick up opens it for takeaway', async () => {
    mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open table P1' }, { timeout: 5000 }));
    expect(screen.getByTestId('where')).toHaveTextContent('/pos?table=3');
    cleanup();
    mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pick up' }, { timeout: 5000 }));
    expect(screen.getByTestId('where')).toHaveTextContent('/pos?type=Takeaway');
  });

  it('the eye icon shows the running order with its total', async () => {
    mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'See order of table G1' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Table G1 · Token 4' });
    expect(await within(dialog).findByText('2 x Paneer Tikka')).toBeInTheDocument();
    expect(within(dialog).getByText('₹500.00')).toBeInTheDocument();
    expect(within(dialog).getByText('₹1368.00')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add items' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/pos?table=1');
  });

  it('says so when the order cannot be loaded (negative)', async () => {
    mockApi({ order: { ok: false, status: 404, json: async () => ({}) } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'See order of table G1' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Table G1 · Token 4' });
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Add items' })).not.toBeInTheDocument();
  });

  it('print bill and take payment open the bill of that table', async () => {
    const calls = mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Print bill for table G1' }, { timeout: 5000 }));
    await act(async () => {});
    expect(calls.some((c) => c.url === '/api/orders/11/bill')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Take payment for table G1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take payment for table P1' })).toBeInTheDocument();
  });

  it('a waiter sees the order icon but no print or payment icon (negative)', async () => {
    auth.value = { user: { email: 'w@pos.local', roles: ['waiter'] } };
    mockApi();
    renderPage();
    expect(await screen.findByRole('button', { name: 'See order of table G1' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print bill for table G1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take payment for table P1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add table' })).not.toBeInTheDocument();
  });

  it('an owner gets Add table, which opens the tables page', async () => {
    auth.value = { user: { email: 'o@pos.local', roles: ['admin'] } };
    mockApi();
    renderPage();
    expect(await screen.findByRole('link', { name: 'Add table' }, { timeout: 5000 })).toHaveAttribute('href', '/admin/tables');
  });

  it('Customer left frees a paid table', async () => {
    const calls = mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Customer left table B1' }, { timeout: 5000 }));
    expect(await screen.findByText('Table B1 is free again.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/tables/4/clear' && c.options?.method === 'POST')).toBe(true);
  });

  it('loads again when an order changes, and on Refresh', async () => {
    const calls = mockApi();
    renderPage();
    await screen.findByRole('button', { name: 'Open table G1' }, { timeout: 5000 });
    const before = calls.filter((c) => c.url === '/api/tables').length;
    await act(async () => { handlers.ReceiveNewOrder?.({}); });
    await act(async () => { handlers.OrderUpdated?.({}); });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await act(async () => {});
    expect(calls.filter((c) => c.url === '/api/tables').length).toBe(before + 3);
  });

  it('says so when there are no tables, when tables are off, and when loading fails (negative)', async () => {
    mockApi({ tables: [] });
    renderPage();
    expect(await screen.findByText('No tables yet. Add them under Menu & stock, Tables.', {}, { timeout: 5000 })).toBeInTheDocument();
    cleanup();
    mockApi({ tablesStatus: 403 });
    renderPage();
    expect(await screen.findByText('Tables are not in your plan.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pick up' })).not.toBeInTheDocument();
    cleanup();
    mockApi({ tablesStatus: 500 });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 })).toBeInTheDocument();
  });
});
