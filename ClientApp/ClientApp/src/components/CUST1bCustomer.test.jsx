// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';

const auth = vi.hoisted(() => ({ roles: ['cashier'] }));
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: auth.roles } }) }));
const caps = vi.hoisted(() => ({ on: ['loyalty', 'offers'] }));
vi.mock('../CapabilityContext', () => ({ useCapabilities: () => ({ has: (k) => caps.on.includes(k) }) }));

import CustomerCard from './CustomerCard';
import CustomersPage from './CustomersPage';
import { lookupMobile, mergeReorder, splitReorder } from './reorderCart';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.roles = ['cashier'];
  caps.on = ['loyalty', 'offers'];
});

const asha = { id: 7, name: 'Asha Patel', phone: '9876543210', points: 0, visits: 2, spent: 850, consentAt: '2026-11-01T10:00:00Z', groupId: 3, favourite: true };
const history = {
  customerId: 7, name: 'Asha Patel', visits: 2, spent: 850, averageBill: 425, customerSince: '2026-11-01T10:00:00Z', lastVisitAt: '2026-12-12T10:00:00Z',
  topDishes: [{ menuItemId: 1, name: 'Gujarati Thali', quantity: 3 }],
  recentOrders: [{ orderId: 41, billId: 51, date: '2026-12-12', total: 350, items: ['1 x Gujarati Thali', '2 x Sweet Lassi'] }],
};
const reorder = {
  orderId: 41,
  lines: [
    { menuItemId: 1, variantId: null, addOnIds: [], choiceIds: [], name: 'Gujarati Thali', quantity: 1, measure: null, note: null, price: 280, available: true, problem: null },
    { menuItemId: 2, variantId: null, addOnIds: [], choiceIds: [], name: 'Sweet Lassi', quantity: 2, measure: null, note: null, price: 0, available: false, problem: 'sold-out' },
  ],
};

const mock = (handler) => {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const call = { url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null };
    calls.push(call);
    const [status, body] = handler(call);
    return { ok: status < 300, status, json: async () => body };
  }));
  return calls;
};

const api = (c) => {
  if (c.url.startsWith('/api/customers/by-phone')) return [200, asha];
  if (c.url === '/api/offers/groups') return [200, [{ id: 3, name: 'Staff', discountPercent: 15 }]];
  if (c.url === '/api/customers/7/history') return [200, history];
  if (c.url.startsWith('/api/customers/7/reorder')) return [200, reorder];
  return [404, null];
};

const card = (phone, onReorder = vi.fn()) =>
  render(<I18nProvider><ToastProvider><CustomerCard phone={phone} onReorder={onReorder} /></ToastProvider></I18nProvider>);

describe('Guest on the POS', () => {
  it('shows the guest name, group and favourite star for a known mobile', async () => {
    const calls = mock(api);
    card('+91 98765 43210');
    expect(await screen.findByText('Asha Patel', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Favourite guest')).toBeInTheDocument();
    expect(await screen.findByText('Group: Staff')).toBeInTheDocument();
    expect(calls[0].url).toBe('/api/customers/by-phone?phone=9876543210');
  });

  it('shows nothing for an unknown mobile or a short number', async () => {
    const calls = mock(() => [404, null]);
    const { container } = card('9123456780');
    await waitFor(() => expect(calls.length).toBe(1), { timeout: 5000 });
    expect(container.querySelector('[data-testid="guest-card"]')).toBeNull();
    cleanup();
    const before = calls.length;
    card('98765');
    await new Promise((r) => setTimeout(r, 400));
    expect(calls.length).toBe(before);
  });

  it('does not look up when loyalty is off or for a waiter', async () => {
    const calls = mock(api);
    caps.on = [];
    card('9876543210');
    await new Promise((r) => setTimeout(r, 400));
    cleanup();
    caps.on = ['loyalty'];
    auth.roles = ['waiter'];
    card('9876543210');
    await new Promise((r) => setTimeout(r, 400));
    expect(calls).toHaveLength(0);
  });

  it('History shows visits, average bill, top dishes and recent orders', async () => {
    mock(api);
    card('9876543210');
    fireEvent.click(await screen.findByRole('button', { name: 'History of Asha Patel' }, { timeout: 5000 }));
    expect(await screen.findByText('₹425.00')).toBeInTheDocument();
    expect(screen.getByText('3 x Gujarati Thali')).toBeInTheDocument();
    expect(screen.getByText('1 x Gujarati Thali, 2 x Sweet Lassi')).toBeInTheDocument();
  });

  it('Reorder adds the dishes that can be sold and says how many were skipped', async () => {
    mock(api);
    const onReorder = vi.fn();
    card('9876543210', onReorder);
    fireEvent.click(await screen.findByRole('button', { name: 'History of Asha Patel' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: /^Reorder the order of/ }));
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder.mock.calls[0][0].map((l) => l.name)).toEqual(['Gujarati Thali']);
    expect(await screen.findByText('1 dishes skipped: sold out or no longer on the menu.')).toBeInTheDocument();
  });

  it('a failed history load says so', async () => {
    mock((c) => (c.url.startsWith('/api/customers/by-phone') ? [200, { ...asha, groupId: null }] : [500, null]));
    card('9876543210');
    fireEvent.click(await screen.findByRole('button', { name: 'History of Asha Patel' }, { timeout: 5000 }));
    expect(await screen.findByText('Could not load the guest\'s orders. Try again.')).toBeInTheDocument();
  });
});

describe('Reorder cart rules', () => {
  const keyOf = (id, v, a, c) => `${id}|${v ?? ''}|${(a ?? []).join(',')}|${(c ?? []).join(',')}`;

  it('splits available and flagged lines', () => {
    expect(splitReorder(reorder.lines).skipped).toBe(1);
    expect(splitReorder(null)).toEqual({ use: [], skipped: 0 });
  });

  it('adds new lines and more of a dish already in the cart, never above 99', () => {
    const cart = [{ key: keyOf(1, null, [], []), id: 1, name: 'Gujarati Thali', price: 280, quantity: 98 }];
    const next = mergeReorder(cart, [{ ...reorder.lines[0], quantity: 3 }, { ...reorder.lines[1], price: 50 }], keyOf);
    expect(next[0].quantity).toBe(99);
    expect(next[1]).toMatchObject({ id: 2, name: 'Sweet Lassi', price: 50, quantity: 2 });
  });

  it('a weighed dish is its own line priced by its weight', () => {
    const next = mergeReorder([], [{ menuItemId: 9, name: 'Paneer (250 g)', quantity: 1, measure: 0.25, price: 400 }], keyOf);
    expect(next[0].price).toBe(100);
    expect(next[0].measure).toBe(0.25);
  });

  it('reads the last 10 digits of a mobile', () => {
    expect(lookupMobile('+91 98765 43210')).toBe('9876543210');
    expect(lookupMobile('98765')).toBeNull();
    expect(lookupMobile(null)).toBeNull();
  });
});

describe('Loyalty guest form details', () => {
  it('sends email, birthday, anniversary, no messages and favourite', async () => {
    const calls = mock((c) => {
      if (c.method === 'PUT') return [200, { ...asha, ...c.body }];
      if (c.url === '/api/customers/settings') return [200, { enabled: true, rupeesPerPoint: 100, pointValue: 1 }];
      if (c.url === '/api/offers/groups') return [403, null];
      return [200, [{ ...asha, email: null }]];
    });
    render(<I18nProvider><ToastProvider><CustomersPage /></ToastProvider></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha Patel' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Email (optional)'), { target: { value: 'asha@example.com' } });
    fireEvent.change(screen.getByLabelText('Birthday day'), { target: { value: '29' } });
    fireEvent.change(screen.getByLabelText('Birthday month'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('No offers or greetings'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = calls.find((c) => c.method === 'PUT').body;
    expect(body.details).toEqual({ email: 'asha@example.com', birthdayDay: 29, birthdayMonth: 2, anniversaryDay: null, anniversaryMonth: null, noMessages: true, favourite: true });
  });

  it('shows the server message under a bad email', async () => {
    mock((c) => {
      if (c.method === 'POST') return [400, { errors: { email: ['Enter an email address like name@example.com, or leave it empty.'] } }];
      if (c.url === '/api/customers/settings') return [200, { enabled: true, rupeesPerPoint: 100, pointValue: 1 }];
      return [200, []];
    });
    render(<I18nProvider><ToastProvider><CustomersPage /></ToastProvider></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Add guest' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText('Email (optional)'), { target: { value: 'asha' } });
    fireEvent.click(screen.getByLabelText(/agreed/i));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter an email address like name@example.com, or leave it empty.')).toBeInTheDocument();
  });
});
