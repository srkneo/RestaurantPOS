// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import AnalysisPage from './AnalysisPage';

const SAMPLE = {
  from: '2026-12-01',
  to: '2026-12-07',
  groupBy: 'day',
  totals: { sales: 2400, bills: 12, averageBill: 200, itemsSold: 30, grossSales: 2400, creditTotal: 0 },
  previous: { sales: 2000, bills: 10, averageBill: 200, itemsSold: 25, grossSales: 2000, creditTotal: 0 },
  changePercent: { sales: 20.0, bills: 20.0 },
  series: [
    { label: '01 Dec', start: '2026-12-01', sales: 1000, bills: 5 },
    { label: '02 Dec', start: '2026-12-02', sales: 1400, bills: 7 },
  ],
  topItems: [
    { name: 'Masala Dosa', quantity: 14, amount: 1400, weekdayQuantity: 8, weekendQuantity: 6 },
    { name: 'Filter Coffee', quantity: 16, amount: 1000, weekdayQuantity: 10, weekendQuantity: 6 },
  ],
  categories: [
    { name: 'South Indian', amount: 1400, share: 58.3 },
    { name: 'Beverages', amount: 1000, share: 41.7 },
  ],
  payments: [
    { name: 'Upi', amount: 1500, share: 62.5 },
    { name: 'Cash', amount: 900, share: 37.5 },
  ],
  weekdayWeekend: {
    weekday: { days: 5, sales: 1400, bills: 7, averagePerDay: 280 },
    weekend: { days: 2, sales: 1000, bills: 5, averagePerDay: 500 },
  },
  dayOfWeek: [
    { day: 'Monday', averageSales: 300, averageBills: 2 },
    { day: 'Tuesday', averageSales: 400, averageBills: 2 },
    { day: 'Wednesday', averageSales: 200, averageBills: 1 },
    { day: 'Thursday', averageSales: 250, averageBills: 1 },
    { day: 'Friday', averageSales: 250, averageBills: 1 },
    { day: 'Saturday', averageSales: 600, averageBills: 3 },
    { day: 'Sunday', averageSales: 400, averageBills: 2 },
  ],
  hours: Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    bills: h === 13 ? 7 : h === 20 ? 5 : 0,
    sales: h === 13 ? 1400 : h === 20 ? 1000 : 0,
  })),
  movers: {
    rising: [{ name: 'Masala Dosa', quantity: 14, previousQuantity: 8, change: 6 }],
    falling: [{ name: 'Idli', quantity: 5, previousQuantity: 12, change: -7 }],
  },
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

describe('AnalysisPage', () => {
  it('shows KPI tiles, delta percentages, movers, top items and sends range & groupBy queries', async () => {
    const urls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      urls.push(String(url));
      return { ok: true, status: 200, json: async () => SAMPLE };
    }));

    render(<MemoryRouter><I18nProvider><AnalysisPage /></I18nProvider></MemoryRouter>);

    expect(await screen.findByText('₹2400.00')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('₹200.00')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getAllByText(/20\.0%/).length).toBeGreaterThanOrEqual(1);

    const topSection = screen.getByRole('region', { name: 'Top items' });
    expect(within(topSection).getByText('Masala Dosa')).toBeInTheDocument();
    expect(within(topSection).getByText('Filter Coffee')).toBeInTheDocument();
    expect(screen.getByText('Idli')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    await vi.waitFor(() => expect(urls.some((u) => u.includes('/api/reports/analysis?from=2026-12-01&to=2026-12-07'))).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    await vi.waitFor(() => expect(urls.some((u) => u.includes('groupBy=week'))).toBe(true));
  });

  it('toggles Show as table to display chart data cleanly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => SAMPLE })));
    render(<MemoryRouter><I18nProvider><AnalysisPage /></I18nProvider></MemoryRouter>);

    await screen.findByText('₹2400.00');
    const seriesSection = screen.getByRole('region', { name: 'Sales over time', exact: true });
    const toggleButtons = screen.getAllByRole('button', { name: 'Show as table' });
    expect(toggleButtons.length).toBeGreaterThanOrEqual(3);
    fireEvent.click(toggleButtons[0]);
    expect(within(seriesSection).getByRole('table')).toBeInTheDocument();
    expect(within(seriesSection).getByText('01 Dec')).toBeInTheDocument();
    expect(within(seriesSection).getByText('₹1000.00')).toBeInTheDocument();
  });

  it('shows empty state when there are no bills and error state with retry when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ...SAMPLE,
        totals: { sales: 0, bills: 0, averageBill: 0, itemsSold: 0, grossSales: 0, creditTotal: 0 },
        series: [],
        topItems: [],
        categories: [],
        payments: [],
      }),
    })));

    const first = render(<MemoryRouter><I18nProvider><AnalysisPage /></I18nProvider></MemoryRouter>);
    expect(await screen.findByText('No sales in this period.')).toBeInTheDocument();
    first.unmount();

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ message: 'Choose up to two years.' }) })));
    render(<MemoryRouter><I18nProvider><AnalysisPage /></I18nProvider></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose up to two years.');
  });
});
