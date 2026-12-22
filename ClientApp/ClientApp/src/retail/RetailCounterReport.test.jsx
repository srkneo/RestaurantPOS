// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailCounterReport from './RetailCounterReport';

// P6-02b (Mahesh, 15 Dec 2026): the owner's report by cashier and the list of what was taken off at the counter.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CASHIERS = [
  { userId: 'u-asha', name: 'Asha', bills: 2, sales: 190, discounts: 1, discountAmount: 10, returns: 0, returnAmount: 0, voids: 1, voidAmount: 50 },
  { userId: null, name: 'Not known', bills: 4, sales: 400, discounts: 0, discountAmount: 0, returns: 0, returnAmount: 0, voids: 0, voidAmount: 0 },
];
const VOIDS = [
  { id: 5, kind: 'line', name: 'Amul Butter', quantity: 2, amount: 112, lines: 0, reason: 'changed mind', userName: 'Asha', approvedBy: 'Meena', createdAt: '2026-12-15T06:00:00Z' },
  { id: 4, kind: 'bill', name: null, quantity: 0, amount: 81, lines: 3, reason: null, userName: 'Meena', approvedBy: null, createdAt: '2026-12-15T05:00:00Z' },
  { id: 3, kind: 'held', name: 'Aunty', quantity: 0, amount: 40, lines: 2, reason: null, userName: 'Asha', approvedBy: 'Meena', createdAt: '2026-12-15T04:00:00Z' },
];

function mockApi(cashiers, voids) {
  const urls = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    urls.push(url);
    const answer = url.startsWith('/api/retail/reports/cashiers') ? cashiers : voids;
    if (!answer) return { ok: false, status: 403, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => answer };
  }));
  return urls;
}

const show = (from, to) => render(<I18nProvider initialLang="en"><RetailCounterReport from={from} to={to} /></I18nProvider>);

describe('Counter report', () => {
  it('lists the days by cashier and everything taken off with who allowed it', async () => {
    const urls = mockApi(CASHIERS, VOIDS);
    show('2026-12-01', '2026-12-15');
    const asha = await screen.findByTestId('retail-cashier-u-asha', {}, { timeout: 5000 });
    expect(asha).toHaveTextContent('Asha');
    expect(asha).toHaveTextContent('₹190.00');
    expect(asha).toHaveTextContent('1 · ₹10.00');
    expect(asha).toHaveTextContent('1 · ₹50.00');
    expect(screen.getByTestId('retail-cashier-unknown')).toHaveTextContent('Not known (older bills)');
    expect(screen.getByTestId('retail-void-5')).toHaveTextContent('Amul Butter × 2');
    expect(screen.getByTestId('retail-void-5')).toHaveTextContent('Meena');
    expect(screen.getByTestId('retail-void-5')).toHaveTextContent('changed mind');
    expect(screen.getByTestId('retail-void-4')).toHaveTextContent('Whole bill (3 items)');
    expect(screen.getByTestId('retail-void-4')).toHaveTextContent('No PIN asked');
    expect(screen.getByTestId('retail-void-3')).toHaveTextContent('Held bill Aunty (2 items)');
    expect(urls).toContain('/api/retail/reports/cashiers?from=2026-12-01&to=2026-12-15');
    expect(urls).toContain('/api/retail/voids?from=2026-12-01&to=2026-12-15');
  });

  it('says when nothing was taken off', async () => {
    mockApi([], []);
    show('2026-12-15', '2026-12-15');
    expect(await screen.findByTestId('retail-voids-none', {}, { timeout: 5000 })).toHaveTextContent('Nothing was taken off in these days.');
    expect(screen.getByText('No bills in these days.')).toBeInTheDocument();
  });

  it('shows nothing when the lists cannot be read (negative)', async () => {
    const urls = mockApi(null, null);
    const { container } = show('2026-12-15', '2026-12-15');
    await new Promise((r) => setTimeout(r, 50));
    expect(urls.length).toBe(2);
    expect(container).toBeEmptyDOMElement();
  });
});
