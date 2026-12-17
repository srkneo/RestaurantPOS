// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';
import BillReceipt from '../print/BillReceipt';
import { discountLabel } from './categoryDiscount';

// CPN1b2 (Mahesh, 13 Dec 2026): coupon code and customer group discount in the bill window and on the printed bill.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BILL = {
  id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', itemsTotal: 500, total: 450, discount: 50,
  couponCode: 'SAVE10', amountPaid: 0, amountDue: 450, version: 1, payments: [], lines: [],
};

// order: the order the bill window reads; group: what /api/offers/guest-group gives (null = 404).
function mockApi({ order = { id: 3, orderType: 'Takeaway', items: [] }, group = null, check = null } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ key: `${options?.method ?? 'GET'} ${url}`, body: options?.body ? JSON.parse(options.body) : undefined });
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (url === '/api/auth/me') return reply(200, { email: 'x@test.local', roles: ['cashier'] });
    if (url === '/api/print-settings') return reply(200, { paperWidth: 80, printLanguage: 'en' });
    if (url === '/api/orders/3/bill' && options?.method === 'POST') return reply(201, BILL);
    if (url === '/api/orders/3/bill') return reply(404, {});
    if (url === '/api/orders/3') return reply(200, order);
    if (url.startsWith('/api/offers/guest-group')) return group ? reply(200, group) : reply(404, {});
    if (url.startsWith('/api/offers/coupon-check')) return check ? check(url) : reply(404, {});
    return reply(404, {});
  }));
  return calls;
}

const renderDialog = () => render(
  <I18nProvider initialLang="en">
    <AuthProvider>
      <ToastProvider>
        <BillDialog orderId={3} onClose={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>,
);

const posted = (calls) => calls.find((c) => c.key === 'POST /api/orders/3/bill')?.body;
const t = (key, v) => ({
  'coupon.line': `Discount (coupon ${v?.code})`, 'offerGroup.line': `Discount (${v?.name} ${v?.percent}%)`,
}[key] ?? key);

describe('discount line names', () => {
  it('names the coupon or the group on the bill', () => {
    expect(discountLabel({ couponCode: 'SAVE10' }, t, 'print.discount')).toBe('Discount (coupon SAVE10)');
    expect(discountLabel({ customerGroupName: 'Staff', customerGroupPercent: 15 }, t, 'print.discount')).toBe('Discount (Staff 15%)');
    expect(discountLabel({ discount: 20 }, t, 'print.discount')).toBe('print.discount');
  });
});

describe('Coupon in the bill window', () => {
  it('applies a coupon and sends only the code', async () => {
    const calls = mockApi({ check: () => ({ ok: true, status: 200, json: async () => ({ code: 'SAVE10', discount: 50 }) }) });
    renderDialog();
    fireEvent.change(await screen.findByLabelText('Coupon code'), { target: { value: 'save10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByTestId('coupon-chip')).toHaveTextContent('Coupon SAVE10: ₹50.00 off');
    expect(calls.some((c) => c.key === 'GET /api/offers/coupon-check?orderId=3&code=save10')).toBe(true);
    expect(screen.queryByLabelText('Percent off')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(posted(calls)).toBeDefined());
    expect(posted(calls)).toEqual({ couponCode: 'SAVE10' });
    expect(await screen.findByTestId('bill-discount-line')).toHaveTextContent('Discount (coupon SAVE10)');
  });

  it('shows the server message for a bad code and sends no coupon (negative)', async () => {
    const calls = mockApi({ check: () => ({ ok: false, status: 400, json: async () => ({ message: 'Coupon NOPE1 is not valid.' }) }) });
    renderDialog();
    fireEvent.change(await screen.findByLabelText('Coupon code'), { target: { value: 'NOPE1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Coupon NOPE1 is not valid.');
    expect(screen.queryByTestId('coupon-chip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(posted(calls)).toBeDefined());
    expect(posted(calls).couponCode).toBeUndefined();
  });

  it('an empty code is not checked (negative)', async () => {
    const calls = mockApi();
    renderDialog();
    await screen.findByLabelText('Coupon code');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Enter a coupon code.')).toBeInTheDocument();
    expect(calls.some((c) => c.key.includes('coupon-check'))).toBe(false);
  });

  it('removing the coupon brings back the own discount', async () => {
    mockApi({ check: () => ({ ok: true, status: 200, json: async () => ({ code: 'SAVE10', discount: 50 }) }) });
    renderDialog();
    fireEvent.change(await screen.findByLabelText('Coupon code'), { target: { value: 'SAVE10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByTestId('coupon-chip');
    fireEvent.click(screen.getByRole('button', { name: 'Remove coupon' }));
    expect(screen.queryByTestId('coupon-chip')).toBeNull();
    expect(screen.getByLabelText('Percent off')).toBeInTheDocument();
  });
});

describe('Customer group in the bill window', () => {
  const order = { id: 3, orderType: 'Takeaway', customerPhone: '98250 12345', items: [] };
  const group = { groupId: 5, name: 'Staff', discountPercent: 15 };

  it('the group chip is on for a grouped guest and sends the group discount', async () => {
    const calls = mockApi({ order, group });
    renderDialog();
    expect(await screen.findByTestId('group-chip')).toHaveTextContent('Staff group: 15% off');
    expect(calls.some((c) => c.key === 'GET /api/offers/guest-group?phone=98250%2012345')).toBe(true);
    expect(screen.queryByLabelText('Coupon code')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(posted(calls)).toBeDefined());
    expect(posted(calls)).toEqual({ useGroupDiscount: true });
  });

  it('the cashier can remove the group discount (negative)', async () => {
    const calls = mockApi({ order, group });
    renderDialog();
    await screen.findByTestId('group-chip');
    fireEvent.click(screen.getByRole('button', { name: 'Remove group discount' }));
    expect(screen.getByTestId('group-give')).toHaveTextContent('Give Staff group discount (15%)');
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await waitFor(() => expect(posted(calls)).toBeDefined());
    expect(posted(calls).useGroupDiscount).toBeUndefined();
  });

  it('no chip without a mobile number, or for a group with no discount (negative)', async () => {
    let calls = mockApi({ order: { id: 3, orderType: 'Takeaway', items: [] }, group });
    renderDialog();
    await screen.findByLabelText('Coupon code');
    expect(screen.queryByTestId('group-chip')).toBeNull();
    expect(calls.some((c) => c.key.includes('guest-group'))).toBe(false);
    cleanup();

    calls = mockApi({ order, group: { ...group, discountPercent: 0 } });
    renderDialog();
    await screen.findByLabelText('Coupon code');
    await waitFor(() => expect(calls.some((c) => c.key.includes('guest-group'))).toBe(true));
    expect(screen.queryByTestId('group-chip')).toBeNull();
    expect(screen.queryByTestId('group-give')).toBeNull();
  });
});

describe('Printed bill', () => {
  it('shows the group discount line', () => {
    render(<BillReceipt bill={{
      ...BILL, couponCode: null, customerGroupName: 'Staff', customerGroupPercent: 15, discount: 75, total: 425, taxMode: 'None',
      issuedAt: '2026-12-13T06:30:00Z', orderLabel: 'Takeaway', tokenNumber: 7, taxableValue: 425, cgst: 0, sgst: 0, roundOff: 0, printCount: 0,
      store: { restaurantName: 'Anand Thali House' }, lines: [{ itemName: 'Thali', quantity: 2, unitPrice: 250, amount: 500 }], taxSummary: [],
    }} />);
    expect(screen.getByTestId('receipt-discount')).toHaveTextContent('Discount (Staff 15%)');
  });
});
