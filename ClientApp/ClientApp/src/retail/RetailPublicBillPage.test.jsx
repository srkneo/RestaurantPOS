// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailPublicBillPage from './RetailPublicBillPage';

const BILL = {
  id: 31, number: 5, billNo: 'INV/26-27/5', status: 'paid', paidAt: null, mrpTotal: 56, gross: 50, discount: 0, roundOff: 0, total: 50, saving: 6, cash: 50, change: 0, upi: 0, khata: 0, hsn: [],
  lines: [{ productId: 1, name: 'Salt 1 kg', unit: 'piece', quantity: 2, mrp: 28, price: 25, total: 50, offerSaving: 0 }],
};

function open(...answers) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    calls.push(url);
    const [status, body] = answers.length > 1 ? answers.shift() : answers[0];
    return { ok: status < 300, status, json: async () => body };
  }));
  render(<MemoryRouter initialEntries={['/bill/shop/tok-1']}><I18nProvider initialLang="en"><Routes><Route path="/bill/shop/:token" element={<RetailPublicBillPage />} /></Routes></I18nProvider></MemoryRouter>);
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('EBILL1: grocery bill behind a link', () => {
  it('shows the bill and prints it', async () => {
    const calls = open([200, { receipt: BILL, store: { shopName: 'Shree Kirana' } }]);
    const receipt = await screen.findByTestId('retail-receipt');
    expect(receipt).toHaveTextContent('Shree Kirana');
    expect(receipt).toHaveTextContent('Salt 1 kg');
    expect(calls).toContain('/api/public/retail-bill/tok-1');
    let shown = false;
    vi.stubGlobal('print', () => { shown = document.body.classList.contains('retail-printing'); });
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(shown).toBe(true);
    expect(document.body).not.toHaveClass('retail-printing');
  });

  it('a wrong link says so (negative)', async () => {
    open([404, {}]);
    expect(await screen.findByText('This bill link does not work any more.')).toBeInTheDocument();
    expect(screen.queryByTestId('retail-receipt')).not.toBeInTheDocument();
  });

  it('a server error can be tried again (negative)', async () => {
    open([500, {}], [200, { receipt: BILL, store: { shopName: 'Shree Kirana' } }]);
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByTestId('retail-receipt')).toBeInTheDocument();
  });
});
