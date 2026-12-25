// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import ExpensesPage from './ExpensesPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Expenses page', () => {
  it('records an expense paid from the till and lists today', async () => {
    const calls = [];
    let list = { businessDate: '2026-11-18', total: 0, fromTill: 0, expenses: [] };
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      calls.push({ url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
      if (options.method === 'POST') {
        list = { ...list, total: 120, fromTill: 120,
          expenses: [{ id: 1, businessDate: '2026-11-18', category: 'Milk', amount: 120, paidFrom: 'Till', note: 'Amul', at: '2026-11-18T05:00:00Z' }] };
        return { ok: true, status: 201, json: async () => list.expenses[0] };
      }
      return { ok: true, status: 200, json: async () => list };
    }));
    render(<I18nProvider><ToastProvider><ExpensesPage /></ToastProvider></I18nProvider>);

    expect(await screen.findByText('No expenses recorded today.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Milk' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Amul' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));

    expect(await screen.findByText('Expense of ₹120.00 saved.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ category: 'Milk', amount: 120, paidFrom: 'Till', note: 'Amul' });
    expect(await screen.findByText('Amul')).toBeInTheDocument();
  });

  it('checks the amount and shows server errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => (options.method === 'POST'
      ? { ok: false, status: 400, json: async () => ({ message: 'Open a till shift first, or choose paid from elsewhere.' }) }
      : { ok: true, status: 200, json: async () => ({ businessDate: '2026-11-18', total: 0, fromTill: 0, expenses: [] }) })));
    render(<I18nProvider><ToastProvider><ExpensesPage /></ToastProvider></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Save expense' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount above 0.');
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    expect(await screen.findByText('Open a till shift first, or choose paid from elsewhere.')).toBeInTheDocument();
  });

  it('renders expense rows with shared phone card markers (UX5)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({
        businessDate: '2026-12-02', total: 120, fromTill: 120,
        expenses: [{ id: 1, at: '2026-12-02T10:00:00Z', category: 'Milk', paidFrom: 'Till', note: 'Amul gold delivery', amount: 120 }],
      }),
    })));
    render(<I18nProvider><ToastProvider><ExpensesPage /></ToastProvider></I18nProvider>);
    const row = (await screen.findByText('Amul gold delivery')).closest('tr');
    expect(row.closest('table')).toHaveClass('pos-cards-table');
    expect(within(row).getByText('Amul gold delivery')).toHaveAttribute('data-label', 'Note');
  });

  // EXPFIX1 (owner, 24 Dec 2026)
  it('corrects a wrong expense with a reason; a corrected line has no button (negative)', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      if (options?.method === 'POST') { calls.push([url, JSON.parse(options.body)]); return { ok: true, status: 200, json: async () => null }; }
      return { ok: true, status: 200, json: async () => ({ businessDate: '2026-12-02', total: 1320, fromTill: 1320, expenses: [
        { id: 1, at: '2026-12-02T10:00:00Z', category: 'Milk', paidFrom: 'Till', note: 'Amul', amount: 1200, corrected: false },
        { id: 2, at: '2026-12-02T10:01:00Z', category: 'Gas', paidFrom: 'Till', note: null, amount: 50, corrected: true },
        { id: 3, at: '2026-12-02T10:02:00Z', category: 'Gas', paidFrom: 'Till', note: 'Correction: twice', amount: -50, correctsId: 2 },
      ] }) };
    }));
    render(<I18nProvider initialLang="en"><ToastProvider><ExpensesPage /></ToastProvider></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Correct Milk ₹1200.00' }));
    expect(screen.queryByRole('button', { name: /Correct Gas/ })).not.toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: 'Correct an expense' });
    const save = () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save correction' }));
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '120' } });
    save();
    expect(within(dialog).getByText('Write why the expense is corrected.')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Why is it corrected?'), { target: { value: 'One zero too many' } });
    save();
    expect(await screen.findByText('Expense corrected.')).toBeInTheDocument();
    expect(calls[0]).toEqual(['/api/expenses/1/correct', { reason: 'One zero too many', expense: { category: 'Milk', amount: 120, paidFrom: 'Till', note: 'Amul' } }]);
    // It did not happen at all: no new line goes with it.
    fireEvent.click(await screen.findByRole('button', { name: 'Correct Milk ₹1200.00' }));
    fireEvent.click(screen.getByLabelText('This expense did not happen'));
    expect(within(screen.getByRole('dialog')).queryByLabelText('Amount')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Why is it corrected?'), { target: { value: 'Typed twice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1][1]).toEqual({ reason: 'Typed twice', expense: null });
  });
});
