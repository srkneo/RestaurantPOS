// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import ComplimentaryPanel, { canComplimentary, checkComplimentary } from './ComplimentaryPanel';
import { billWhatsAppUrl } from './billShare';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

// COMP1b (Mahesh, 13 Dec 2026): complimentary dishes from the bill window, on the printed bill and in WhatsApp.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ORDER = {
  id: 5,
  items: [
    { id: 11, itemName: 'Gujarati Thali', quantity: 1, unitPrice: 200, complimentary: false },
    { id: 12, itemName: 'Gulab Jamun', quantity: 1, unitPrice: 60, complimentary: false },
    { id: 13, itemName: 'Masala Chaas', quantity: 1, unitPrice: 30, complimentary: true },
  ],
};

function mockApi(status = 200, reply = { complimentaryValue: 90 }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET', body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/orders/5') return { ok: true, status: 200, json: async () => ORDER };
    return { ok: status === 200, status, json: async () => reply };
  }));
  return calls;
}

const show = (props) => render(
  <I18nProvider>
    <ComplimentaryPanel orderId={5} needsPin={false} onDone={vi.fn()} onCancel={vi.fn()} {...props} />
  </I18nProvider>,
);

describe('complimentary rules', () => {
  it('lets owner, manager and cashier mark dishes free, never a waiter', () => {
    expect(canComplimentary(['admin'])).toBe(true);
    expect(canComplimentary(['manager'])).toBe(true);
    expect(canComplimentary(['cashier'])).toBe(true);
    expect(canComplimentary(['waiter'])).toBe(false);
  });

  it('needs dishes, a reason of 3 to 100 characters and a PIN for a cashier', () => {
    expect(checkComplimentary({ itemIds: [], reason: 'Birthday' }, false)).toBe('comp.pickItems');
    expect(checkComplimentary({ wholeOrder: true, reason: 'ab' }, false)).toBe('comp.badReason');
    expect(checkComplimentary({ itemIds: [1], reason: 'x'.repeat(101) }, false)).toBe('comp.badReason');
    expect(checkComplimentary({ itemIds: [1], reason: 'Birthday' }, true)).toBe('approval.pinRequired');
    expect(checkComplimentary({ itemIds: [1], reason: 'Birthday', pin: '4321' }, true)).toBeNull();
    expect(checkComplimentary({ wholeOrder: true, reason: '  Owner family  ' }, false)).toBeNull();
  });

  it('has every text in English, Hindi and Gujarati', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('comp.') || ['bill.complimentaryLine', 'print.free', 'print.complimentary', 'share.billComplimentary'].includes(k));
    expect(keys.length).toBeGreaterThanOrEqual(13);
    for (const k of keys) {
      expect(hi[k], k).toBeTruthy();
      expect(gu[k], k).toBeTruthy();
    }
  });

  it('puts the complimentary value in the WhatsApp bill', () => {
    const bill = {
      id: 9, orderId: 5, invoiceNumber: 'INV/26-27/000009', status: 'Unpaid', total: 210, discount: 0, amountPaid: 0, amountDue: 210, version: 1, payments: [], complimentaryValue: 60, complimentaryReason: 'Birthday guest',
      store: { restaurantName: 'Anand Thali' }, lines: [{ itemName: 'Gulab Jamun', quantity: 1, amount: 0, complimentary: true }],
    };
    const t = (key, values = {}) => en[key].replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
    const text = decodeURIComponent(billWhatsAppUrl(bill, t).split('text=')[1]);
    expect(text).toContain('Birthday guest');
  });
});

describe('ComplimentaryPanel', () => {
  it('shows a free dish struck out, and sends the picked dishes with the reason', async () => {
    const calls = mockApi();
    const onDone = vi.fn();
    show({ onDone });
    expect(await screen.findByText('1 × Gulab Jamun')).toBeInTheDocument();
    expect(screen.getByText(en['comp.free'])).toBeInTheDocument();
    expect(screen.getByTestId('comp-item-13')).toBeDisabled();
    fireEvent.click(screen.getByTestId('comp-item-12'));
    fireEvent.change(screen.getByLabelText(en['comp.reason']), { target: { value: 'Birthday guest' } });
    fireEvent.click(screen.getByRole('button', { name: en['comp.save'] }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const post = calls.find((c) => c.method === 'POST');
    expect(post.url).toBe('/api/orders/5/complimentary');
    expect(post.body).toEqual({ itemIds: [12], wholeOrder: false, reason: 'Birthday guest' });
  });

  it('refuses without a reason and asks a cashier for the PIN', async () => {
    const calls = mockApi();
    show({ needsPin: true });
    await screen.findByTestId('comp-item-12');
    fireEvent.click(screen.getByTestId('comp-whole'));
    fireEvent.click(screen.getByRole('button', { name: en['comp.save'] }));
    expect(screen.getByRole('alert')).toHaveTextContent(en['comp.badReason']);
    fireEvent.change(screen.getByLabelText(en['comp.reason']), { target: { value: 'Owner family' } });
    fireEvent.click(screen.getByRole('button', { name: en['comp.save'] }));
    expect(screen.getByRole('alert')).toHaveTextContent(en['approval.pinRequired']);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(screen.getByLabelText(en['approval.pin']), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: en['comp.save'] }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ itemIds: null, wholeOrder: true, reason: 'Owner family', approverPin: '4321' });
  });

  it('shows the server message when the bill is already paid', async () => {
    mockApi(409, { code: 'paid', message: 'This bill is already paid. Void it first if it must change.' });
    const onDone = vi.fn();
    show({ onDone });
    await screen.findByTestId('comp-item-12');
    fireEvent.click(screen.getByTestId('comp-item-12'));
    fireEvent.change(screen.getByLabelText(en['comp.reason']), { target: { value: 'Birthday guest' } });
    fireEvent.click(screen.getByRole('button', { name: en['comp.save'] }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already paid');
    expect(onDone).not.toHaveBeenCalled();
  });
});
