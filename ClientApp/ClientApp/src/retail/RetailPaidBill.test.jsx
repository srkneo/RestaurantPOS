// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';
import { counterKey } from './retailKeys';
import { clampSize, readLayout, saveLayout } from './tillLayout';

// GROCUI7 (24 Dec 2026): the paid bill shows everything, has a key for each button, and the parts of the till can be resized.
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { displayName: 'Ramesh', email: 'r@shop.local', roles: ['cashier'] } }) }));

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const LABEL = 'Scan barcode or type code or name';
const PHONE = 'Customer mobile for the e-bill';
const BUTTER = { id: 1, name: 'Amul Butter 100 g', localName: null, shortCode: 'S0068', barcodes: [], mrp: 58, sellingPrice: 55, unit: 'pack' };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: null, phone: null, gstin: null, header: null, footer: null };
const PAID = { id: 50, number: 12, status: 'paid', holdName: null, mrpTotal: 58, gross: 55, discountName: null, discount: 0, roundOff: 0, total: 55, saving: 3, cash: 100, upi: 0, change: 45, paidAt: '2026-12-22T06:30:00Z', lines: [], hsn: [] };

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    calls.push({ key, body: options?.body ? JSON.parse(options.body) : null });
    const answer = {
      'GET /api/retail/discounts': [], 'GET /api/retail/store': STORE, 'GET /api/retail/sales/held': [], 'GET /api/retail/khata/customers': [],
      'GET /api/retail/products/code/BUTTER': BUTTER, 'POST /api/retail/sales': PAID,
    }[key];
    return answer ? { ok: true, status: 200, json: async () => answer } : { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}
const add = async (box) => {
  fireEvent.change(box, { target: { value: 'BUTTER' } });
  fireEvent.submit(box.closest('form'));
  return screen.findByTestId('retail-line-1');
};
const open = async () => {
  const calls = mockApi();
  render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);
  const box = await screen.findByLabelText(LABEL, {}, { timeout: 5000 });
  await add(box);
  return { calls, box };
};
const paid = async () => {
  const { calls, box } = await open();
  fireEvent.keyDown(box, { key: 'F2' });
  fireEvent.keyDown(await screen.findByLabelText('Cash'), { key: 'C', shiftKey: true });
  return { calls, box, last: await screen.findByRole('region', { name: 'Last bill' }) };
};

describe('the pay window', () => {
  it('Shift+2 takes the second amount beside Customer gives, shows the change and saves nothing yet', async () => {
    const { calls, box } = await open();
    fireEvent.keyDown(box, { key: 'F2' });
    const cash = await screen.findByLabelText('Cash');
    expect(screen.getByRole('button', { name: '₹100' })).toHaveAttribute('aria-keyshortcuts', 'Shift+2');
    fireEvent.keyDown(cash, { key: '@', code: 'Digit2', shiftKey: true });
    expect(cash).toHaveValue('100');
    expect(screen.getByTestId('retail-pay-check')).toHaveTextContent('Give back ₹45.00');
    expect(calls.some((c) => c.key === 'POST /api/retail/sales')).toBe(false);
    fireEvent.submit(cash.closest('form'));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /api/retail/sales')?.body).toMatchObject({ cash: 100, upi: 0 }));
  });

  it('a number without Shift, or an amount that is not there, changes nothing (negative)', async () => {
    const { box } = await open();
    fireEvent.keyDown(box, { key: 'F2' });
    const cash = await screen.findByLabelText('Cash');
    fireEvent.keyDown(cash, { key: '2', code: 'Digit2' });
    fireEvent.keyDown(cash, { key: '(', code: 'Digit9', shiftKey: true });
    expect(cash).toHaveValue('');
  });
});

describe('the paid bill', () => {
  it('shows the mobile number at once, Shift+F9 goes to it and Enter opens WhatsApp', async () => {
    const { box, last } = await paid();
    const phone = within(last).getByLabelText(PHONE);
    expect(phone).toBeVisible();
    fireEvent.keyDown(box, { key: 'F9', shiftKey: true });
    await waitFor(() => expect(phone).toHaveFocus());
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.change(phone, { target: { value: '98250' } });
    fireEvent.keyDown(phone, { key: 'Enter' });
    expect(click).not.toHaveBeenCalled();
    fireEvent.change(phone, { target: { value: '9825012345' } });
    fireEvent.keyDown(phone, { key: 'Enter' });
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.instances[0].href).toContain('919825012345');
  });

  it('Esc from the empty scan box goes to the next customer; with an item on the bill the paid bill stays', async () => {
    const { box, last } = await paid();
    await add(box);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(last).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Amul Butter 100 g' }));
    await waitFor(() => expect(screen.queryByTestId('retail-line-1')).not.toBeInTheDocument());
    fireEvent.keyDown(box, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Last bill' })).not.toBeInTheDocument());
  });

  it('is one line while the next bill is made, and Send bill opens it again', async () => {
    const { box, last } = await paid();
    // Also after the cashier sent this bill.
    fireEvent.keyDown(box, { key: 'F9', shiftKey: true });
    await add(box);
    expect(within(last).getByLabelText(PHONE)).not.toBeVisible();
    expect(within(last).getByRole('button', { name: 'Print bill' })).toBeVisible();
    fireEvent.click(within(last).getByRole('button', { name: 'Send bill' }));
    await waitFor(() => expect(within(last).getByLabelText(PHONE)).toBeVisible());
  });

  it('knows its two new keys only with a paid bill (negative)', () => {
    expect([counterKey({ key: 'F9', shiftKey: true }, { hasReceipt: true }), counterKey({ key: 'F9', shiftKey: true }, {})]).toEqual(['send', null]);
    const scan = { inScan: true, scanEmpty: true };
    expect(counterKey({ key: 'Escape' }, { ...scan, hasReceipt: true })).toBe('next');
    expect([counterKey({ key: 'Escape' }, scan), counterKey({ key: 'Escape' }, { ...scan, hasReceipt: true, hasLines: true }),
      counterKey({ key: 'Escape' }, { ...scan, hasReceipt: true, scanEmpty: false }), counterKey({ key: 'Escape' }, { hasReceipt: true })]).toEqual(['scan', 'scan', 'scan', 'scan']);
  });
});

describe('the sizes of the till', () => {
  const box = (width, height, left = 0, top = 0) => ({ width, height, left, top, right: left + width, bottom: top + height, x: left, y: top });
  const sizes = () => vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    if (this.classList.contains('retail-side')) return box(352, 400, 928, 100);
    if (this.classList.contains('retail-last')) return box(352, 200, 928, 510);
    return box(1280, 700);
  });

  it('dragging the line makes the right side wider, a double click puts it back, and the size is kept on this computer', async () => {
    await open();
    sizes();
    const line = screen.getByRole('separator', { name: /right side/ });
    fireEvent.pointerDown(line, { pointerId: 1 });
    fireEvent.pointerMove(line, { clientX: 780 });
    fireEvent.pointerUp(line);
    fireEvent.pointerMove(line, { clientX: 600 });
    expect(line).toHaveAttribute('aria-valuenow', '500');
    expect(line.closest('main').style.getPropertyValue('--till-side')).toBe('500px');
    expect(readLayout()).toEqual({ side: 500, last: null });
    fireEvent.doubleClick(line);
    expect(readLayout()).toEqual({ side: null, last: null });
    expect(line.closest('main').style.getPropertyValue('--till-side')).toBe('');
  });

  it('the arrow keys move the line under the amount, and do not change the bill', async () => {
    const { box: scan, last } = await paid();
    expect(screen.queryByRole('separator', { name: /paid bill/ })).not.toBeInTheDocument();
    await add(scan);
    fireEvent.click(within(last).getByRole('button', { name: 'Send bill' }));
    sizes();
    const line = screen.getByRole('separator', { name: /paid bill/ });
    fireEvent.keyDown(line, { key: 'ArrowUp' });
    expect(line).toHaveAttribute('aria-valuenow', '224');
    expect(last.closest('main').style.getPropertyValue('--till-last')).toBe('224px');
  });

  it('always leaves room for the items and for Take payment, and ignores a broken saved size (negative)', () => {
    expect(clampSize('side', 5000, { totalWidth: 1000 })).toBe(520);
    expect(clampSize('side', 10, { totalWidth: 1000 })).toBe(288);
    expect(clampSize('last', 900, { totalHeight: 600 })).toBe(390);
    window.localStorage.setItem('pos.till.layout', '{broken');
    expect(readLayout()).toEqual({ side: null, last: null });
    saveLayout({ side: 99999, last: 'x' });
    expect(readLayout()).toEqual({ side: 720, last: null });
  });
});
