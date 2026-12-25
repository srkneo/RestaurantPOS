// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailShiftsPage from './RetailShiftsPage';

// P6-01b (Mahesh, 15 Dec 2026): the shift screen. A cashier opens and closes their shift; the owner sees every shift.
const auth = vi.hoisted(() => ({ value: { user: { email: 'cashier@pos.local', roles: ['cashier'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'cashier@pos.local', roles: ['cashier'] } };
});

const X = {
  id: 7, kind: 'X', userName: 'Asha', openedAt: '2026-12-15T03:30:00Z', closedAt: null, closedBy: null, openingCash: 1000, bills: 3, sales: 628,
  cashSales: 289, upiSales: 50, khataSales: 289, discounts: 0, saving: 0, returns: 0, cashRefunds: 0, upiRefunds: 0, khataCashIn: 100, khataUpiIn: 50,
  expectedCash: 1389, countedCash: null, difference: null, counts: [], note: null,
};
const zOf = (counted, note = null) => ({
  ...X, kind: 'Z', closedAt: '2026-12-15T12:30:00Z', closedBy: 'Asha', countedCash: counted, difference: counted - 1389, note,
  counts: [{ value: 500, count: 2, amount: 1000 }, { value: 100, count: 3, amount: 300 }],
});

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, url, body });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url, body);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailShiftsPage /></ToastProvider></I18nProvider>);

describe('Shifts page', () => {
  it('opens a shift with the cash in the drawer and refuses an empty box (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/shifts/current': () => [200, { shiftsRequired: true, shift: null }],
      'POST /api/retail/shifts/open': (url, body) => [200, { ...X, openingCash: body.openingCash, expectedCash: body.openingCash, bills: 0 }],
    });
    show();
    expect(await screen.findByTestId('retail-shift-state', {}, { timeout: 5000 })).toHaveTextContent('You have no open shift. Open it before taking payment.');
    fireEvent.click(screen.getByRole('button', { name: 'Open shift' }));
    expect(await screen.findByText('Type the cash in the drawer (0 if none).')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/retail/shifts/open')).toBe(false);

    fireEvent.change(screen.getByLabelText('Cash in the drawer now (₹)'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open shift' }));
    expect(await screen.findByTestId('retail-shift-report')).toHaveTextContent('X report (shift open)');
    expect(calls.find((c) => c.key === 'POST /api/retail/shifts/open').body).toEqual({ openingCash: 1000 });
    expect(screen.getByTestId('retail-shift-expected')).toHaveTextContent('₹1000.00');
    // A cashier sees no list of everyone's shifts.
    expect(screen.queryByText('All shifts at this shop (last 7 days)')).not.toBeInTheDocument();
  });

  it('shows the server message when the shift is already open (negative)', async () => {
    mockApi({
      'GET /api/retail/shifts/current': () => [200, { shiftsRequired: false, shift: null }],
      'POST /api/retail/shifts/open': () => [409, { message: 'Your shift is already open.' }],
    });
    show();
    fireEvent.change(await screen.findByLabelText('Cash in the drawer now (₹)', {}, { timeout: 5000 }), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open shift' }));
    expect(await screen.findByText('Your shift is already open.')).toBeInTheDocument();
  });

  // GCASH1 (owner, 24 Dec 2026)
  it('takes cash out with a reason, shows it on the report, and refuses a wrong amount or no reason (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/shifts/current': () => [200, { shiftsRequired: false, shift: X }],
      'POST /api/retail/shifts/current/cash': (url, body) => (body.amount > 1389
        ? [400, { message: 'The drawer should hold only ₹1389.00.' }]
        : [200, { ...X, expectedCash: 1389 - body.amount, moves: [{ id: 1, kind: 'out', amount: body.amount, reason: body.reason }] }]),
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Cash in or out' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog', { name: 'Cash in or out' });
    const save = () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByLabelText('Cash out')).toBeChecked();
    save();
    expect(within(dialog).getByText('Type an amount above 0, like 200 or 200.50.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '5000' } });
    save();
    expect(within(dialog).getByText('Write what the cash is for.')).toBeInTheDocument();
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: ' Tea ' } });
    save();
    expect(await within(dialog).findByText('The drawer should hold only ₹1389.00.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '89.50' } });
    save();
    expect(await screen.findByTestId('retail-shift-move')).toHaveTextContent('Cash out: Tea');
    expect(screen.getByTestId('retail-shift-expected')).toHaveTextContent('₹1299.50');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.at(-1).body).toEqual({ kind: 'out', amount: 89.5, reason: 'Tea' });
  });

  it('closes the shift with a count, asks for a note when short, then shows the Z report', async () => {
    const calls = mockApi({
      'GET /api/retail/shifts/current': () => [200, { shiftsRequired: false, shift: X }],
      'POST /api/retail/shifts/current/close': (url, body) => [200, zOf(1379, body.note)],
    });
    show();
    expect(await screen.findByTestId('retail-shift-bills', {}, { timeout: 5000 })).toHaveTextContent('3');
    expect(screen.getByTestId('retail-shift-expected')).toHaveTextContent('₹1389.00');
    fireEvent.click(screen.getByRole('button', { name: 'Close shift' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('₹500', { exact: true }), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText('₹100', { exact: true }), { target: { value: '3' } });
    fireEvent.change(within(dialog).getByLabelText('₹20', { exact: true }), { target: { value: '3' } });
    fireEvent.change(within(dialog).getByLabelText('₹10', { exact: true }), { target: { value: '1.5' } });
    expect(within(dialog).getByTestId('retail-count-check')).toHaveTextContent('Type a whole number of ₹10 pieces (0 to 10000).');
    fireEvent.change(within(dialog).getByLabelText('₹10', { exact: true }), { target: { value: '1' } });
    fireEvent.change(within(dialog).getByLabelText('₹1', { exact: true }), { target: { value: '9' } });
    expect(within(dialog).getByTestId('retail-count-check')).toHaveTextContent('Counted ₹1379.00 · Expected ₹1389.00 · Short ₹10.00');

    // Short with no note: refused on the screen, nothing sent (negative).
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close shift' }));
    expect(await within(dialog).findByText('The cash does not match. Write a note for the manager.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/retail/shifts/current/close')).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('Note for the manager'), { target: { value: 'Gave ₹10 extra change' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close shift' }));
    await waitFor(() => expect(screen.getByTestId('retail-shift-state')).toHaveTextContent('Your shift is closed. Here is its Z report.'));
    expect(calls.find((c) => c.key === 'POST /api/retail/shifts/current/close').body).toEqual({
      counts: { 500: 2, 100: 3, 20: 3, 10: 1, 1: 9 }, note: 'Gave ₹10 extra change',
    });
    const report = screen.getByTestId('retail-shift-report');
    expect(report).toHaveTextContent('Z report (shift closed)');
    expect(screen.getByTestId('retail-shift-difference')).toHaveTextContent('₹10.00');
    expect(report).toHaveTextContent('Short');
    expect(report).toHaveTextContent('Note: Gave ₹10 extra change');
  });

  it('lets the owner see every shift, close one left open and switch the rule on', async () => {
    auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] } };
    const rows = [
      { id: 9, userName: 'Ravi', openedAt: '2026-12-15T04:00:00Z', closedAt: null, closedBy: null, openingCash: 200, expectedCash: null, countedCash: null, difference: null, note: null },
      { id: 7, userName: 'Asha', openedAt: '2026-12-15T03:30:00Z', closedAt: '2026-12-15T12:30:00Z', closedBy: 'Asha', openingCash: 1000, expectedCash: 1389, countedCash: 1379, difference: -10, note: 'x' },
    ];
    const calls = mockApi({
      'GET /api/retail/shifts/current': () => [200, { shiftsRequired: false, shift: null }],
      'GET /api/retail/shifts': () => [200, rows],
      'GET /api/retail/shifts/9/report': () => [200, { ...X, id: 9, userName: 'Ravi', openingCash: 200, expectedCash: 200, bills: 0 }],
      'POST /api/retail/shifts/9/close': () => [200, { ...zOf(200), id: 9, userName: 'Ravi', difference: 0, closedBy: 'Owner' }],
      'PUT /api/retail/settings': (url, body) => [200, { shiftsRequired: body.shiftsRequired }],
    });
    show();
    expect(await screen.findByTestId('retail-shift-row-7', {}, { timeout: 5000 })).toHaveTextContent('Short ₹10.00');
    expect(screen.getByTestId('retail-shift-row-9')).toHaveTextContent('Open');

    fireEvent.click(screen.getByLabelText('Cashiers must open a shift before taking payment'));
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /api/retail/settings')?.body).toEqual({ shiftsRequired: true }));
    expect(await screen.findByText('Cashiers now open a shift before billing.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close shift of Ravi' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Count the drawer of Ravi');
    fireEvent.change(within(dialog).getByLabelText('₹100', { exact: true }), { target: { value: '2' } });
    expect(within(dialog).getByTestId('retail-count-check')).toHaveTextContent('Counted ₹200.00 · Expected ₹200.00 · Matches');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close shift' }));
    expect(await screen.findByText('Shift of Ravi closed.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/shifts/9/close').body).toEqual({ counts: { 100: 2 }, note: null });
  });

  it('shows the error state when the shift cannot be read (negative)', async () => {
    mockApi({ 'GET /api/retail/shifts/current': () => [500, {}] });
    show();
    expect(await screen.findByRole('button', { name: /try again|retry/i }, { timeout: 5000 })).toBeInTheDocument();
  });
});
