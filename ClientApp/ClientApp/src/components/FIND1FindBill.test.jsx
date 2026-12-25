// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import FindBill from './FindBill';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BILLS = [
  { id: 9, orderId: 41, invoiceNumber: 'INV/26-27/0009', businessDate: '2026-11-02', total: 533, status: 'Paid', customerName: 'Ramesh', customerPhone: '9825011223' },
  { id: 3, orderId: 12, invoiceNumber: 'INV/26-27/0003', businessDate: '2026-10-01', total: 90, status: 'Void', customerName: null, customerPhone: null },
];

// FIND1 (owner, 24 Dec 2026)
describe('Find an old bill', () => {
  const show = (answer) => {
    vi.stubGlobal('fetch', vi.fn(async () => answer));
    const onOpen = vi.fn();
    const onClose = vi.fn();
    render(<I18nProvider initialLang="en"><FindBill onOpen={onOpen} onClose={onClose} /></I18nProvider>);
    return { onOpen, onClose };
  };
  const find = (text) => {
    fireEvent.change(screen.getByLabelText('Bill number or mobile number'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  };

  it('lists the bills and opens one; a void bill has no Open button (negative)', async () => {
    const { onOpen } = show({ ok: true, json: async () => BILLS });
    expect(screen.getByLabelText('Bill number or mobile number')).toHaveFocus();
    find(' +91 98250 11223 ');
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill INV/26-27/0009' }));
    expect(fetch).toHaveBeenCalledWith('/api/bills/find?q=%2B91%2098250%2011223');
    expect(onOpen).toHaveBeenCalledWith(41);
    expect(screen.getByText(/02-11-2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open bill INV/26-27/0003' })).not.toBeInTheDocument();
  });

  it('says so when nothing is typed, nothing is found or the server refuses (negative)', async () => {
    show({ ok: true, json: async () => [] });
    find('  ');
    expect(screen.getByRole('alert')).toHaveTextContent('Type a bill number or a mobile number.');
    expect(fetch).not.toHaveBeenCalled();
    find('77');
    expect(await screen.findByRole('status')).toHaveTextContent('No bill found.');
    fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ message: 'Your session has ended.' }) });
    find('78');
    expect(await screen.findByText('Your session has ended.')).toBeInTheDocument();
  });

  it('closes with Esc', () => {
    const { onClose } = show({ ok: true, json: async () => [] });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
