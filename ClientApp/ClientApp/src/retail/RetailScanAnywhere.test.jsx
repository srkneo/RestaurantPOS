// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, createEvent, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { displayName: 'Ramesh', email: 'r@shop.local', roles: ['cashier'] } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const product = (id, name, price, barcode) => ({ id, name, localName: null, shortCode: null, unit: 'pack', mrp: price + 3, sellingPrice: price, gstRate: 5, barcodes: [barcode] });
const SALT = product(2, 'Salt 1 kg', 25, '8901000000019');
const OIL = product(3, 'Oil 1 l', 140, '8901000000026');

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    calls.push({ key, body: options?.body ? JSON.parse(options.body) : null });
    const answer = {
      'GET /api/retail/discounts': [],
      'GET /api/retail/store': { shopName: 'Shree Kirana' },
      'GET /api/retail/sales/held': [],
      'GET /api/retail/products/code/8901000000019': SALT,
      'GET /api/retail/products/code/8901000000026': OIL,
    }[key];
    return answer ? { ok: true, status: 200, json: async () => answer } : { ok: false, status: 404, json: async () => [] };
  }));
  return calls;
}

// Like a scanner: each key goes down and lands in the box, then Enter.
// FLAKY4 (24 Dec 2026): the page tells a scan from typing by the time of each key. The time was the test machine's own, so on a busy PC
// the keys came too slowly for a scan and the test failed by chance. The keys now carry a scanner's times, 5 ms apart.
let clock = 1000;
function pressKey(box, key, gap = 5) {
  clock += gap;
  const event = createEvent.keyDown(box, { key });
  Object.defineProperty(event, 'timeStamp', { value: clock });
  return fireEvent(box, event);
}

function scanInto(box, code, gap = 5) {
  clock += 1000;
  for (const key of code) {
    pressKey(box, key, gap);
    if (box.tagName === 'INPUT') fireEvent.change(box, { target: { value: box.value + key } });
  }
  return pressKey(box, 'Enter', gap);
}

async function open() {
  const calls = mockApi();
  render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);
  const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
  fireEvent.change(box, { target: { value: SALT.barcodes[0] } });
  fireEvent.submit(box.closest('form'));
  await screen.findByTestId('retail-line-2');
  return calls;
}

describe('GROCUI3 scan anywhere', () => {
  it('adds the item when nothing has the cursor, and Enter presses no button', async () => {
    await open();
    expect(scanInto(screen.getByRole('button', { name: /^Take payment/ }), OIL.barcodes[0])).toBe(false);
    expect(await screen.findByTestId('retail-line-3')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a scan in the quantity box adds the item and keeps the quantity', async () => {
    await open();
    const qty = screen.getByLabelText('Quantity of Salt 1 kg');
    fireEvent.change(qty, { target: { value: '3' } });
    scanInto(qty, OIL.barcodes[0]);
    expect(await screen.findByTestId('retail-line-3')).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity of Salt 1 kg')).toHaveValue(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a scan in the held-bill name leaves the name as it was', async () => {
    await open();
    const name = screen.getByLabelText('Name for held bill (optional)');
    fireEvent.change(name, { target: { value: 'Asha' } });
    scanInto(name, OIL.barcodes[0]);
    await screen.findByTestId('retail-line-3');
    expect(name).toHaveValue('Asha');
  });

  it('a scan in the cash box never pays the bill: the box is put back and the cashier is told (neg)', async () => {
    const calls = await open();
    fireEvent.click(screen.getByRole('button', { name: /^Take payment/ }));
    const cash = await screen.findByLabelText('Cash');
    fireEvent.change(cash, { target: { value: '5' } });
    expect(scanInto(cash, OIL.barcodes[0])).toBe(false);
    expect(cash).toHaveValue('5');
    expect(screen.getByRole('alert')).toHaveTextContent('That scan was not added.');
    expect(screen.queryByTestId('retail-line-3')).toBeNull();
    expect(calls.some((c) => c.key === 'POST /api/retail/sales')).toBe(false);
  });

  it('one tap on a note fills the cash and shows the change', async () => {
    const calls = await open();
    fireEvent.click(screen.getByRole('button', { name: /^Take payment/ }));
    fireEvent.change(await screen.findByLabelText('UPI'), { target: { value: '10' } });
    expect(screen.getByRole('group', { name: 'Customer gives' })).toHaveTextContent('Customer gives₹30Shift+1₹50Shift+2₹100Shift+3₹200Shift+4');
    fireEvent.click(screen.getByRole('button', { name: '₹50' }));
    expect(screen.getByLabelText('Cash')).toHaveValue('50');
    expect(screen.getByLabelText('UPI')).toHaveValue('');
    expect(screen.getByTestId('retail-pay-check')).toHaveTextContent('Give back ₹25.00');
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /api/retail/sales')?.body).toMatchObject({ cash: 50, upi: 0 }));
  });

  it('typing by hand is left alone (neg)', async () => {
    await open();
    const name = screen.getByLabelText('Name for held bill (optional)');
    expect(scanInto(name, 'Asha2')).toBe(true);
    expect(name).toHaveValue('Asha2');
  });

  it('a barcode typed by hand, slower than a scanner, stays in the box (neg)', async () => {
    const calls = await open();
    const name = screen.getByLabelText('Name for held bill (optional)');
    expect(scanInto(name, OIL.barcodes[0], 60)).toBe(true);
    expect(name).toHaveValue(OIL.barcodes[0]);
    expect(calls.some((c) => c.key === `GET /api/retail/products/code/${OIL.barcodes[0]}`)).toBe(false);
  });
});
