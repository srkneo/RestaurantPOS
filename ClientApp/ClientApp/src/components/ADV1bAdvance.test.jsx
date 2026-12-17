// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import AdvanceOrderButton from './AdvanceOrderButton';
import AdvanceOrdersTab from './AdvanceOrdersTab';
import AdvanceTodayChip from './AdvanceTodayChip';
import { checkAdvance, checkWhen, dayKey, groupByDay, localInput, openToday } from './advanceOrders';

// ADV1b (Mahesh, 13 Dec 2026): advance orders on the POS, the Advance tab and the top bar count.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const path = String(url).split('?')[0];
    const key = `${options?.method ?? 'GET'} ${path}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, url: String(url), body });
    const handler = routes[key];
    return handler ? handler(body) : reply(404, {});
  }));
  return calls;
}

const wrap = (node) => render(<I18nProvider initialLang="en"><ToastProvider><MemoryRouter>{node}</MemoryRouter></ToastProvider></I18nProvider>);
const ON = { 'GET /api/advance-orders/settings': () => reply(200, { advanceOrdersEnabled: true, advanceLeadMinutes: 60 }) };
const at = (days, hour = 18) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };
const ORDER = (id, days, extra = {}) => ({
  id, orderType: 'Takeaway', customerName: `Riya ${id}`, customerPhone: '9876543210', deliveryAddress: null, scheduledFor: at(days).toISOString(),
  itemsText: '1 x Chocolate cake', orderValue: 500, note: null, status: 'Booked', advancePaid: 200, advanceUsed: 0, toReturn: 0,
  kitchenOrderId: null, tokenNumber: null, releaseProblem: null, cancelReason: null, version: 1, payments: [], ...extra,
});

describe('advance order rules', () => {
  it('blocks a time in the past, too soon or too far ahead', () => {
    const now = new Date(2026, 11, 13, 10, 0);
    expect(checkWhen('', now)).toBe('advance.whenNeeded');
    expect(checkWhen(localInput(new Date(2026, 11, 12, 18, 0)), now)).toBe('advance.whenPast');
    expect(checkWhen(localInput(new Date(2026, 11, 13, 10, 20)), now)).toBe('advance.whenPast');
    expect(checkWhen(localInput(new Date(2027, 1, 20, 10, 0)), now)).toBe('advance.whenFar');
    expect(checkWhen(localInput(new Date(2026, 11, 14, 18, 0)), now)).toBeNull();
  });

  it('allows no advance, refuses a negative one or one above the order value', () => {
    expect(checkAdvance('', 500)).toBeNull();
    expect(checkAdvance('500', 500)).toBeNull();
    expect(checkAdvance('-1', 500)).toBe('advance.amountBad');
    expect(checkAdvance('abc', 500)).toBe('advance.amountBad');
    expect(checkAdvance('501', 500)).toBe('advance.amountTooMuch');
  });

  it('groups orders by today, tomorrow and later, soonest first', () => {
    const now = new Date(2026, 11, 13, 10, 0);
    const list = [
      { id: 3, scheduledFor: new Date(2026, 11, 20, 9, 0).toISOString() },
      { id: 2, scheduledFor: new Date(2026, 11, 14, 9, 0).toISOString() },
      { id: 1, scheduledFor: new Date(2026, 11, 13, 19, 0).toISOString() },
      { id: 4, scheduledFor: new Date(2026, 11, 13, 12, 0).toISOString(), status: 'Cancelled' },
    ];
    const groups = groupByDay(list, now);
    expect(groups.today.map((o) => o.id)).toEqual([4, 1]);
    expect(groups.tomorrow.map((o) => o.id)).toEqual([2]);
    expect(groups.later.map((o) => o.id)).toEqual([3]);
    expect(openToday(list, now)).toBe(1);
    expect(dayKey(now)).toBe('2026-12-13');
  });
});

describe('Advance order on the POS', () => {
  const props = {
    orderType: 'Takeaway', customerName: 'Riya', customerPhone: '98765 43210', deliveryAddress: '', orderValue: 1000, hasOpen: false,
    lines: () => [{ menuItemId: 5, quantity: 2 }],
  };

  it('is hidden when the owner has not turned advance orders on', async () => {
    const calls = mockApi({ 'GET /api/advance-orders/settings': () => reply(200, { advanceOrdersEnabled: false, advanceLeadMinutes: 60 }) });
    wrap(<AdvanceOrderButton {...props} />);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(screen.queryByTestId('pos-advance')).not.toBeInTheDocument();
  });

  it('blocks a date in the past, then books with the advance', async () => {
    const onBooked = vi.fn();
    const calls = mockApi({ ...ON, 'POST /api/advance-orders': (body) => reply(201, { id: 9, ...body, status: 'Booked' }) });
    wrap(<AdvanceOrderButton {...props} onBooked={onBooked} />);
    fireEvent.click(await screen.findByTestId('pos-advance'));

    fireEvent.change(screen.getByLabelText('Date and time'), { target: { value: localInput(at(-1)) } });
    fireEvent.click(screen.getByRole('button', { name: 'Book advance order' }));
    expect(await screen.findByText('Choose a time at least 30 minutes from now.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/advance-orders')).toBe(false);

    fireEvent.change(screen.getByLabelText('Date and time'), { target: { value: localInput(at(1)) } });
    fireEvent.change(screen.getByLabelText('Advance (₹)'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'UPI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Book advance order' }));
    await waitFor(() => expect(onBooked).toHaveBeenCalled());
    const post = calls.find((c) => c.key === 'POST /api/advance-orders');
    expect(post.body).toMatchObject({ orderType: 'Takeaway', customerName: 'Riya', advanceAmount: 300, advanceMethod: 'Upi', items: [{ menuItemId: 5, quantity: 2 }] });
    expect(new Date(post.body.scheduledFor).getTime()).toBe(at(1).getTime());
  });

  it('needs the customer mobile number and no open items', async () => {
    mockApi(ON);
    wrap(<AdvanceOrderButton {...props} customerPhone="123" />);
    fireEvent.click(await screen.findByTestId('pos-advance'));
    expect(await screen.findByText("Type the customer's 10-digit mobile number for an advance order.")).toBeInTheDocument();
    expect(screen.queryByLabelText('Date and time')).not.toBeInTheDocument();
  });

  it('shows the advance above the order value as an error', async () => {
    const calls = mockApi(ON);
    wrap(<AdvanceOrderButton {...props} />);
    fireEvent.click(await screen.findByTestId('pos-advance'));
    fireEvent.change(screen.getByLabelText('Advance (₹)'), { target: { value: '1500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Book advance order' }));
    expect(await screen.findByText('The advance can be at most the order value (₹1000.00).')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/advance-orders')).toBe(false);
  });
});

describe('Advance tab and top bar count', () => {
  it('groups by day and shows what is to be returned', async () => {
    mockApi({
      ...ON,
      'GET /api/advance-orders': () => reply(200, [
        ORDER(1, 0), ORDER(2, 1), ORDER(3, 5),
        ORDER(4, 0, { status: 'Cancelled', toReturn: 200, cancelReason: 'Party called off' }),
      ]),
    });
    wrap(<AdvanceOrdersTab />);
    expect(await screen.findByRole('heading', { name: 'Today (2)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tomorrow (1)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Later (1)' })).toBeInTheDocument();
    expect(screen.getByTestId('advance-to-return')).toHaveTextContent('Return ₹200.00 to the customer');
  });

  it('needs a reason to cancel', async () => {
    const calls = mockApi({
      ...ON,
      'GET /api/advance-orders': () => reply(200, [ORDER(1, 1)]),
      'POST /api/advance-orders/1/cancel': (body) => reply(200, { ...ORDER(1, 1), status: 'Cancelled', toReturn: 200, cancelReason: body.reason, version: 2 }),
    });
    wrap(<AdvanceOrdersTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel order' }).at(-1));
    expect(await screen.findByText('Type why the order is cancelled.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/advance-orders/1/cancel')).toBe(false);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Party called off' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel order' }).at(-1));
    expect(await screen.findByTestId('advance-to-return')).toBeInTheDocument();
  });

  it('counts today\'s open advance orders on the POS', async () => {
    mockApi({ ...ON, 'GET /api/advance-orders': () => reply(200, [ORDER(1, 0), ORDER(2, 0, { status: 'Cancelled' })]) });
    wrap(<AdvanceTodayChip />);
    expect(await screen.findByTestId('pos-advance-today')).toHaveTextContent('Advance orders today: 1');
  });
});
