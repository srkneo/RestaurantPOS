// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import PublicBillPage from './PublicBillPage';

const BILL = {
  id: 7,
  invoiceNumber: 'INV/26-27/000010',
  taxMode: 'None',
  taxNote: null,
  issuedAt: '2026-12-01T10:30:00Z',
  status: 'Paid',
  orderLabel: 'Takeaway · Meera',
  tokenNumber: 7,
  customerName: 'Meera',
  itemsTotal: 60,
  discount: 0,
  taxableValue: 60,
  cgst: 0,
  sgst: 0,
  roundOff: 0,
  total: 60,
  amountDue: 0,
  printCount: 0,
  store: { restaurantName: 'Chai Point', outletName: 'Main', footer: 'Visit again' },
  lines: [{ itemName: 'Masala Chai', quantity: 2, unitPrice: 30, amount: 60 }],
  taxSummary: [],
  payments: [{ id: 1, method: 'Cash', amount: 60 }],
};

const renderPublic = (path = '/bill/tok123') => render(
  <MemoryRouter initialEntries={[path]}>
    <I18nProvider initialLang="en">
      <Routes>
        <Route path="/bill/:token" element={<PublicBillPage />} />
      </Routes>
    </I18nProvider>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Public printed bill page (WA2)', () => {
  it('renders the printed receipt, print button and feedback link without signing in', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/public/bill/tok123') {
        return {
          ok: true, status: 200,
          json: async () => ({ bill: BILL, paperWidth: 80, printLanguage: 'en', upiQrUrl: null, reviewQrUrl: null, feedbackToken: 'fb123' }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    }));

    renderPublic();
    expect(await screen.findByTestId('bill-receipt')).toBeInTheDocument();
    expect(screen.getByText('INV/26-27/000010')).toBeInTheDocument();
    expect(screen.getByText('Masala Chai')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rate us' })).toHaveAttribute('href', '/feedback/fb123');

    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('shows not-found message when link is invalid or disabled', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    renderPublic('/bill/bad');
    expect(await screen.findByText('This bill link does not work any more.')).toBeInTheDocument();
  });
});
