// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe as group, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import DayClosePage from '../components/DayClosePage.jsx';
import ExpensesPage from '../components/ExpensesPage.jsx';
import BillDialog from '../components/BillDialog.jsx';
import DuePanel from '../components/DuePanel.jsx';
import DuesPage from '../components/DuesPage.jsx';
import DayReportPage from '../admin/DayReportPage.jsx';
import ReportsPage from '../admin/ReportsPage.jsx';
import PhoneBackupBanner from './PhoneBackupBanner.jsx';
import { installPhone } from './install.js';
import { insert, save } from './store.js';
import { phoneHasPage } from './where.js';
import { hasSqlite, openTestDb } from './testDb.js';

const describe = group.skipIf(!hasSqlite);
let db;
let listeners;
const realFetch = globalThis.fetch;

// The pages with the real engine under them, as in the app.
beforeEach(async () => {
  db = await openTestDb();
  let work = null;
  const bridge = {
    query: (sql, params) => { try { const values = JSON.parse(params); return JSON.stringify({ rows: sql.startsWith('SELECT') ? db.all(sql, values) : (db.run(sql, values), []) }); } catch (e) { return JSON.stringify({ error: e.message }); } },
    begin: () => { work = 'open'; return ''; }, commit: () => { work = null; return ''; }, rollback: () => { work = null; return ''; },
  };
  window.fetch = vi.fn(async () => new Response(null, { status: 599 }));
  window.AioDb = bridge;
  window.AioFiles = { info: () => '{}', sendText: vi.fn() };
  sessionStorage.setItem('phone-open', 'yes');
  const spy = vi.spyOn(document, 'addEventListener');
  installPhone(window, bridge);
  listeners = spy.mock.calls.slice();
  spy.mockRestore();
  expect(work).toBeNull();
  save(db, 'store', { restaurantName: 'Phone Chai', gstin: '24AAACC1206D1ZM' });
  save(db, 'billing', { taxMode: 'Regular', pricesIncludeTax: true, billPrefix: 'INV' });
  const tea = insert(db, 'category', { name: 'Tea', sort: 1, active: 1 });
  insert(db, 'item', { name: 'Chai', price: 2000, category_id: tea, veg: 1, available: 1, rate: 500, sort: 1 });
});
afterEach(() => { cleanup(); listeners.forEach((l) => document.removeEventListener(...l)); vi.restoreAllMocks(); window.fetch = realFetch; ['AioDb', 'AioFiles', 'aioEngine'].forEach((k) => delete window[k]); sessionStorage.clear(); localStorage.clear(); });

const send = async (url, body) => (await window.fetch(url, { method: 'POST', body: JSON.stringify(body) })).json();
const show = (page) => render(<MemoryRouter><I18nProvider><AuthProvider><ToastProvider>{page}</ToastProvider></AuthProvider></I18nProvider></MemoryRouter>);
const type = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
async function sellChai() {
  const { orderId } = await send('/api/orders', { items: [{ menuItemId: 1, quantity: 2 }] });
  const bill = await send(`/api/orders/${orderId}/bill`, {});
  return send(`/api/bills/${bill.id}/payments`, { method: 'Cash', amount: 40, version: 1 });
}

describe('OFFA5 the drawer and expenses in the offline app', () => {
  it('has the pages in its menu', () => {
    ['/dues', '/day-close', '/expenses', '/reports/day', '/admin/reports'].forEach((page) => expect(phoneHasPage(page), page).toBe(true));
    ['/kitchen', '/tokens', '/retail/purchase-orders'].forEach((page) => expect(phoneHasPage(page), page).toBe(false));
  });

  it('opens the drawer, sells, pays for milk and closes with the right difference', async () => {
    show(<DayClosePage />);
    await screen.findByText('No shift is open');
    type('Opening cash', '500');
    fireEvent.click(screen.getByRole('button', { name: 'Open shift' }));
    await screen.findByRole('region', { name: 'Current shift' });
    await sellChai();
    cleanup();

    show(<ExpensesPage />);
    await screen.findByText('No expenses recorded today.');
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Milk' } });
    type('Amount', '120');
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    expect(await screen.findByText(/from the till/)).toHaveTextContent('120');
    cleanup();

    show(<DayClosePage />);
    expect(await screen.findByText(/Expense: Milk/)).toBeInTheDocument();
    type('Counted cash', '410');
    expect(screen.getByTestId('day-preview')).toHaveTextContent('10');
    expect(db.all('SELECT * FROM shift WHERE closed_at IS NOT NULL')).toEqual([]);
  });

  it('an expense from the till without an open drawer is refused and nothing is saved (negative)', async () => {
    show(<ExpensesPage />);
    await screen.findByText('No expenses recorded today.');
    type('Amount', '50');
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Open a till shift first, or choose paid from elsewhere.');
    expect(db.all('SELECT * FROM expense')).toEqual([]);
  });

  it('shows the day report', async () => {
    await sellChai();
    show(<DayReportPage />);
    expect((await screen.findAllByText(/40\.00/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Chai$/).length).toBeGreaterThan(0);
  });
});

describe('OFFA5b khata in the offline app', () => {
  const unpaid = async () => {
    const { orderId } = await send('/api/orders', { items: [{ menuItemId: 1, quantity: 2 }] });
    return send(`/api/orders/${orderId}/bill`, {});
  };
  const addGuest = async (name, phone) => {
    type('Guest mobile number', phone);
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    await screen.findByTestId('due-add-guest');
    type('Guest name', name);
    fireEvent.click(screen.getByLabelText('The guest agrees to be saved in the guest list'));
    fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  };

  it('puts a bill on due for a new guest and takes a part of the money later', async () => {
    const done = vi.fn();
    show(<DuePanel bill={await unpaid()} due={40} isApprover onDone={done} onCancel={() => {}} />);
    await addGuest('Asha', '98765 43210');
    expect(await screen.findByTestId('due-chosen')).toHaveTextContent('Asha');
    fireEvent.click(screen.getByRole('button', { name: 'Put on due' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith(expect.objectContaining({ status: 'Unpaid', amountDue: 40 })));
    cleanup();

    show(<DuesPage />);
    expect(await screen.findByTestId('dues-total')).toHaveTextContent('40');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('heading', { name: /Asha owes/ });
    type('Amount to collect', '15');
    fireEvent.click(screen.getByRole('button', { name: 'Collect' }));
    await waitFor(() => expect(screen.getByTestId('dues-total')).toHaveTextContent('25'));
  });

  it('says what is wrong with the number of a guest (negative)', async () => {
    show(<DuePanel bill={await unpaid()} due={40} isApprover onDone={() => {}} onCancel={() => {}} />);
    await addGuest('Asha', '12');
    expect(await screen.findByRole('alert')).toHaveTextContent("Enter the guest's mobile number.");
    expect(db.all('SELECT * FROM customer')).toEqual([]);
  });
});

describe('OFFA5c changes on a bill in the offline app', () => {
  it('adds a dish, gives one on the house and shares the rest', async () => {
    const { orderId } = await send('/api/orders', { items: [{ menuItemId: 1, quantity: 2 }] });
    await send(`/api/orders/${orderId}/bill`, {});
    show(<BillDialog orderId={orderId} onClose={() => {}} onChanged={() => {}} />);
    fireEvent.click(await screen.findByTestId('bill-add-items'));
    fireEvent.click(await screen.findByRole('button', { name: /^Chai/ }));
    fireEvent.click(screen.getByRole('button', { name: /Add 1/ }));
    await waitFor(() => expect(db.all('SELECT total FROM bill')).toEqual([{ total: 6000 }]));

    fireEvent.click(await screen.findByTestId('bill-comp'));
    fireEvent.click((await screen.findAllByTestId(/^comp-item-/))[1]);
    fireEvent.change(document.getElementById('comp-reason'), { target: { value: 'Regular guest' } });
    fireEvent.click(document.querySelector('[data-testid="comp-panel"] .btn-primary'));
    await waitFor(() => expect(db.all('SELECT total, free_value FROM bill')).toEqual([{ total: 4000, free_value: 2000 }]));

    fireEvent.click(await screen.findByTestId('bill-split'));
    fireEvent.click(screen.getByTestId('split-show'));
    expect(await screen.findByTestId('split-share-2')).toHaveAttribute('data-amount', '20');
    fireEvent.click(screen.getByTestId('split-cash-1'));
    await waitFor(() => expect(db.all('SELECT method, amount FROM payment')).toEqual([{ method: 'Cash', amount: 2000 }]));
  });
});

describe('OFFA6 reports in the offline app', () => {
  it('shows the sales and gives the files to Android, which asks where they go', async () => {
    await sellChai();
    show(<ReportsPage />);
    fireEvent.click(await screen.findByRole('link', { name: 'Download sales (CSV)' }));
    const [name, kind, text] = window.AioFiles.sendText.mock.calls[0];
    expect(name).toMatch(/^sales-\d{4}-\d\d-\d\d-to-\d{4}-\d\d-\d\d\.csv$/);
    expect(kind).toBe('text/csv');
    expect(text).toContain('Item,Chai,2,40.00');
    const others = [...document.querySelectorAll('a[download]')].filter((a) => a.textContent !== 'Download sales (CSV)');
    others.forEach((link) => fireEvent.click(link));
    await waitFor(() => expect(window.AioFiles.sendText).toHaveBeenCalledTimes(1 + others.length));
    expect(others.length).toBeGreaterThanOrEqual(2);
  });

  it('says why a file could not be made (negative)', async () => {
    show(<><PhoneBackupBanner /><a href="/api/reports/sales.csv?from=2026-01-01&to=2026-12-31" download>All</a></>);
    fireEvent.click(screen.getByText('All'));
    expect(await screen.findByText('Choose at most 92 days.')).toBeInTheDocument();
    expect(window.AioFiles.sendText).not.toHaveBeenCalled();
  });
});
