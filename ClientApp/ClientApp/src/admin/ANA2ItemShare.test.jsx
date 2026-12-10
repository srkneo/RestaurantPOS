
// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import AnalysisPage from './AnalysisPage';

// ANA2 (Mahesh, 10 Dec 2026): Other must name its count and open its items; Show as table lists every item with a total.
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
const ITEMS = LETTERS.map((l, i) => ({
  name: `Dish ${l}`,
  quantity: 9 - i,
  amount: (9 - i) * 100,
  weekdayQuantity: 9 - i,
  weekendQuantity: 0,
}));

const SAMPLE = {
  from: '2026-12-01',
  to: '2026-12-07',
  groupBy: 'day',
  totals: { sales: 4500, bills: 3, averageBill: 1500, itemsSold: 45, grossSales: 4500, creditTotal: 0 },
  previous: { sales: 0, bills: 0, averageBill: 0, itemsSold: 0, grossSales: 0, creditTotal: 0 },
  changePercent: { sales: null, bills: null },
  series: [{ label: '01 Dec', start: '2026-12-01', sales: 4500, bills: 3 }],
  topItems: ITEMS,
  categories: [{ name: 'Mains', amount: 4500, share: 100 }],
  allCategories: [{ name: 'Mains', amount: 4500, share: 100 }],
  payments: [{ name: 'Cash', amount: 4500, share: 100 }],
  weekdayWeekend: {
    weekday: { days: 5, sales: 4500, bills: 3, averagePerDay: 900 },
    weekend: { days: 2, sales: 0, bills: 0, averagePerDay: 0 },
  },
  dayOfWeek: [],
  hours: [],
  movers: { rising: [], falling: [] },
};

const show = (data) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => data })));
  return render(<MemoryRouter><I18nProvider><AnalysisPage /></I18nProvider></MemoryRouter>);
};

beforeEach(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ANA2 top items share', () => {
  it('labels Other with its item count, amount, qty and share, and clicking it lists the items inside', async () => {
    show(SAMPLE);
    await screen.findByRole('region', { name: 'Top items share', exact: true });
    const card = screen.getByRole('region', { name: 'Top items share', exact: true });
    // Other = Dish G, H, I = 300 + 200 + 100 = 600 of 4500 = 13.3%, qty 3 + 2 + 1 = 6
    const other = within(card).getByRole('button', { name: 'Other (3 items): ₹600.00, qty 6 (13.3%)' });
    expect(within(card).getByText('Dish A: ₹900.00, qty 9 (20.0%)')).toBeInTheDocument();
    fireEvent.click(other);
    const list = within(card).getByRole('table', { name: 'Items inside Other' });
    expect(within(list).getAllByRole('row')).toHaveLength(4);
    expect(within(list).getByText('Dish G')).toBeInTheDocument();
    expect(within(list).getByText('Dish I')).toBeInTheDocument();
    expect(within(list).queryByText('Dish A')).toBeNull();
  });

  it('Show as table lists every item (no Other row) and a total row equal to the Sales tile', async () => {
    show(SAMPLE);
    await screen.findByRole('region', { name: 'Top items share', exact: true });
    const card = screen.getByRole('region', { name: 'Top items share', exact: true });
    fireEvent.click(within(card).getByRole('button', { name: 'Show as table' }));
    const table = within(card).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(11);
    for (const item of ITEMS) expect(within(table).getByText(item.name)).toBeInTheDocument();
    expect(within(table).queryByText(/^Other/)).toBeNull();
    const rows = within(table).getAllByRole('row');
    const total = rows[rows.length - 1];
    expect(total).toHaveTextContent('Total');
    expect(total).toHaveTextContent('45');
    expect(total).toHaveTextContent('₹4500.00');
    expect(total).toHaveTextContent('100.0%');
    expect(within(card).getByText(/before bill discounts, tax and credit notes/)).toBeInTheDocument();
  });

  it('negative: with 6 items or fewer there is no Other, and an empty day shows no Other at all', async () => {
    const first = show({ ...SAMPLE, topItems: ITEMS.slice(0, 6) });
    await screen.findByRole('region', { name: 'Top items share', exact: true });
    expect(screen.queryByRole('button', { name: /^Other/ })).toBeNull();
    first.unmount();

    show({
      ...SAMPLE,
      totals: { sales: 0, bills: 0, averageBill: 0, itemsSold: 0, grossSales: 0, creditTotal: 0 },
      topItems: [],
      categories: [],
      allCategories: [],
      payments: [],
    });
    expect(await screen.findByText('No sales in this period.')).toBeInTheDocument();
    expect(screen.queryByText(/^Other/)).toBeNull();
  });
});
