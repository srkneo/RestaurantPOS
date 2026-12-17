// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import OffersPage, { couponBody, optionalNumber } from './OffersPage';

// CPN1b1 (Mahesh, 13 Dec 2026): the Offers page for coupon codes and customer groups.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SAVE10 = { id: 1, code: 'SAVE10', kind: 'Percent', value: 10, minBill: 300, maxDiscount: 100, validFrom: null, validTo: '2026-12-31', maxUses: 50, usedCount: 4, active: true };
const FLAT50 = { id: 2, code: 'FLAT50', kind: 'Amount', value: 50, minBill: null, maxDiscount: null, validFrom: null, validTo: null, maxUses: null, usedCount: 0, active: false };
const STAFF = { id: 5, name: 'Staff', discountPercent: 15, guests: 3 };

// routes: { 'GET /api/offers/coupons': () => [status, body] }; unknown routes give 404.
function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push({ key, body: options?.body ? JSON.parse(options.body) : undefined });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, body] = route();
    return { ok: status < 300, status, json: async () => body };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><OffersPage /></ToastProvider></I18nProvider>);

describe('coupon form helpers', () => {
  it('reads empty boxes as not set and numbers as numbers', () => {
    expect(optionalNumber('')).toBeNull();
    expect(optionalNumber(' 12.5 ')).toBe(12.5);
    expect(Number.isNaN(optionalNumber('ten'))).toBe(true);
    expect(couponBody({ code: ' save10 ', kind: 'Percent', value: '10', minBill: '', maxDiscount: '100', validFrom: '', validTo: '2026-12-31', maxUses: '', active: true }))
      .toEqual({ code: 'save10', kind: 'Percent', value: 10, minBill: null, maxDiscount: 100, validFrom: null, validTo: '2026-12-31', maxUses: null, active: true });
  });

  it('drops the largest discount for rupees off and refuses words in number boxes (negative)', () => {
    expect(couponBody({ code: 'A1B', kind: 'Amount', value: '50', minBill: '', maxDiscount: '100', validFrom: '', validTo: '', maxUses: '', active: true }).maxDiscount).toBeNull();
    expect(couponBody({ code: 'A1B', kind: 'Percent', value: 'ten', minBill: '', maxDiscount: '', validFrom: '', validTo: '', maxUses: '', active: true })).toBeNull();
    expect(couponBody({ code: 'A1B', kind: 'Percent', value: '10', minBill: '', maxDiscount: '', validFrom: '', validTo: '', maxUses: 'many', active: true })).toBeNull();
  });
});

describe('Offers page', () => {
  it('lists coupons and groups', async () => {
    mockApi({ 'GET /api/offers/coupons': () => [200, [SAVE10, FLAT50]], 'GET /api/offers/groups': () => [200, [STAFF]] });
    show();
    const row = await screen.findByTestId('coupon-row-SAVE10');
    expect(row).toHaveTextContent('10% off (up to ₹100.00)');
    expect(row).toHaveTextContent('… – 2026-12-31');
    expect(row).toHaveTextContent('4 of 50');
    expect(row).toHaveTextContent('On');
    expect(screen.getByTestId('coupon-row-FLAT50')).toHaveTextContent('₹50.00 off');
    expect(screen.getByTestId('coupon-row-FLAT50')).toHaveTextContent('Any day');
    expect(screen.getByTestId('group-row-5')).toHaveTextContent('15% off');
  });

  it('adds a coupon and shows the server message when it is refused (negative)', async () => {
    const calls = mockApi({
      'GET /api/offers/coupons': () => [200, []],
      'GET /api/offers/groups': () => [200, []],
      'POST /api/offers/coupons': () => [400, { message: 'Coupon SAVE10 already exists.' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add coupon' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Code'), { target: { value: 'save10' } });
    fireEvent.change(within(dialog).getByLabelText('Discount (%)'), { target: { value: '10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Coupon SAVE10 already exists.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/offers/coupons').body).toMatchObject({ code: 'save10', kind: 'Percent', value: 10, maxUses: null });
  });

  it('does not send a coupon with words in a number box (negative)', async () => {
    const calls = mockApi({ 'GET /api/offers/coupons': () => [200, []], 'GET /api/offers/groups': () => [200, []] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add coupon' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Code'), { target: { value: 'FLAT50' } });
    fireEvent.change(within(dialog).getByLabelText('Discount type'), { target: { value: 'Amount' } });
    expect(within(dialog).queryByLabelText('Largest discount (₹, empty for no limit)')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Discount (₹)'), { target: { value: 'fifty' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Type numbers only in the number boxes.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/offers/coupons')).toBe(false);
  });

  it('turns a coupon off with all its other settings kept', async () => {
    const calls = mockApi({
      'GET /api/offers/coupons': () => [200, [SAVE10]],
      'GET /api/offers/groups': () => [200, []],
      'PUT /api/offers/coupons/1': () => [200, { ...SAVE10, active: false }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/offers/coupons/1')).toBe(true));
    expect(calls.find((c) => c.key === 'PUT /api/offers/coupons/1').body).toEqual({
      code: 'SAVE10', kind: 'Percent', value: 10, minBill: 300, maxDiscount: 100, validFrom: null, validTo: '2026-12-31', maxUses: 50, active: false,
    });
  });

  it('adds a group and deletes one after confirming', async () => {
    let groups = [STAFF];
    const calls = mockApi({
      'GET /api/offers/coupons': () => [200, []],
      'GET /api/offers/groups': () => [200, groups],
      'POST /api/offers/groups': () => [201, { id: 6, name: 'Students', discountPercent: 10, guests: 0 }],
      'DELETE /api/offers/groups/5': () => { groups = []; return [204, null]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add group' }));
    let dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Group name'), { target: { value: ' Students ' } });
    fireEvent.change(within(dialog).getByLabelText('Group discount (%)'), { target: { value: '10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/offers/groups')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /api/offers/groups').body).toEqual({ name: 'Students', discountPercent: 10 });

    fireEvent.click(within(screen.getByTestId('group-row-5')).getByRole('button', { name: 'Delete' }));
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Its guests stay in your loyalty list, without a group.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/offers/groups/5')).toBe(true));
    expect(await screen.findByText('No customer groups yet.')).toBeInTheDocument();
  });

  it('a group with no percent is not sent (negative)', async () => {
    const calls = mockApi({ 'GET /api/offers/coupons': () => [200, []], 'GET /api/offers/groups': () => [200, []] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add group' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Group name'), { target: { value: 'Staff' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Type numbers only in the number boxes.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/offers/groups')).toBe(false);
  });

  it('shows the plan message and no Add buttons when offers are off (negative)', async () => {
    const OFF = 'Coupons and customer groups are not in your plan. Ask your provider to switch it on.';
    mockApi({ 'GET /api/offers/coupons': () => [403, { message: OFF, capability: 'offers' }], 'GET /api/offers/groups': () => [403, { message: OFF }] });
    show();
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add coupon' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
