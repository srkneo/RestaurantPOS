// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';
import { guestsProblem } from './GuestsField';
import GuestReportSection from '../admin/GuestReportSection';
import BillReceipt from '../print/BillReceipt';

// GUEST1b (billing gaps, spec 26): the Guests box on the POS, Guests on the bill and the Guests report section.
vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'DineIn',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true, simpleCounter: false,
};
const TABLES = [{ id: 1, tableNumber: '5', status: 'Free' }];

function mockApi(askGuests) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET', body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/menuitems') return { ok: true, status: 200, json: async () => [{ id: 3, name: 'Fries', price: 90, category: 'Sides', isVeg: true }] };
    if (url === '/api/tables') return { ok: true, status: 200, json: async () => TABLES };
    if (url === '/api/store/settings') return { ok: true, status: 200, json: async () => ({ ...SETTINGS, askGuests }) };
    if (url === '/api/orders' && options?.method === 'POST') return { ok: true, status: 200, json: async () => ({ orderId: 7, tokenNumber: 12 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const posts = (calls) => calls.filter((c) => c.url === '/api/orders' && c.method === 'POST');

const openPos = async () => {
  render(<MemoryRouter initialEntries={['/pos?table=1']}><I18nProvider initialLang="en"><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Fries' }, { timeout: 5000 }));
  await waitFor(() => expect(screen.getByLabelText('Table', { exact: true })).toHaveTextContent('5'));
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Guests on the POS', () => {
  it('when required, Place order is refused until the number of guests is chosen', async () => {
    const calls = mockApi('required');
    await openPos();
    expect(screen.getByLabelText('Guests (needed)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Enter the number of guests.')).toBeInTheDocument();
    expect(posts(calls)).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: '4 guests' }));
    expect(screen.getByRole('button', { name: '4 guests' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body.guests).toBe(4);
  });

  it('when optional, the order goes without a number, and a typed number is sent', async () => {
    const calls = mockApi('optional');
    await openPos();
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).not.toHaveProperty('guests');
  });

  it('refuses a number outside 1 to 99 (negative)', async () => {
    const calls = mockApi('optional');
    await openPos();
    fireEvent.change(screen.getByLabelText('Guests'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('The number of guests must be from 1 to 99.')).toBeInTheDocument();
    expect(posts(calls)).toHaveLength(0);
  });

  it('shows no Guests box when the owner has not turned it on (negative)', async () => {
    const calls = mockApi('off');
    await openPos();
    expect(screen.queryByLabelText('Guests')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).not.toHaveProperty('guests');
  });

  it('guestsProblem checks the typed number for each setting', () => {
    expect(guestsProblem('required', '')).toBe('guests.needed');
    expect(guestsProblem('optional', '')).toBeNull();
    expect(guestsProblem('optional', '12')).toBeNull();
    expect(guestsProblem('optional', '99')).toBeNull();
    expect(guestsProblem('optional', '0')).toBe('guests.bad');
    expect(guestsProblem('optional', '100')).toBe('guests.bad');
    expect(guestsProblem('optional', '2a')).toBe('guests.bad');
  });
});

describe('Guests on the bill and in the report', () => {
  const BILL = {
    id: 7, invoiceNumber: 'INV/26-27/000007', taxMode: 'None', issuedAt: '2026-11-15T06:30:00Z', status: 'Unpaid', orderLabel: 'Table 5',
    tokenNumber: 12, itemsTotal: 360, discount: 0, taxableValue: 360, cgst: 0, sgst: 0, roundOff: 0, total: 360, amountDue: 360, printCount: 0,
    store: { restaurantName: 'Annapurna', outletName: 'Main' }, lines: [{ itemName: 'Fries', quantity: 4, unitPrice: 90, amount: 360 }], taxSummary: [], payments: [],
  };

  it('prints the number of guests only when there is one', () => {
    const { unmount } = render(<BillReceipt bill={{ ...BILL, guests: 4 }} />);
    expect(screen.getByTestId('receipt-guests')).toHaveTextContent('4');
    unmount();
    render(<BillReceipt bill={BILL} />);
    expect(screen.queryByTestId('receipt-guests')).toBeNull();
  });

  it('shows guests and the average per guest for the days', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ guests: 7, dineInBills: 3, billsWithGuests: 2, total: 1750, averagePerGuest: 250,
        days: [{ date: '2026-12-13', guests: 7, bills: 2, total: 1750, averagePerGuest: 250 }] }),
    })));
    render(<I18nProvider initialLang="en"><GuestReportSection from="2026-12-13" to="2026-12-13" /></I18nProvider>);
    expect(await screen.findByText('₹250.00', { selector: '.h4' })).toBeInTheDocument();
    expect(screen.getByText('Dine-in bills without a number of guests (not in the average): 1')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/reports/guests?from=2026-12-13&to=2026-12-13');
  });

  it('says so when no guests were recorded, and shows the server message on an error (negative)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ guests: 0, dineInBills: 0, billsWithGuests: 0, total: 0, averagePerGuest: 0, days: [] }) })));
    const { unmount } = render(<I18nProvider initialLang="en"><GuestReportSection from="2026-12-13" to="2026-12-13" /></I18nProvider>);
    expect(await screen.findByTestId('guest-report-none')).toBeInTheDocument();
    unmount();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ message: 'Choose at most 92 days.' }) })));
    render(<I18nProvider initialLang="en"><GuestReportSection from="2026-01-01" to="2026-12-13" /></I18nProvider>);
    expect(await screen.findByText('Choose at most 92 days.')).toBeInTheDocument();
  });
});
