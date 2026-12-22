// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailReturnsPage, { refundsFor, lineBack, returnBody, readBillNumber, billUrl } from './RetailReturnsPage';

// RTL08c (Mahesh, 15 Dec 2026): the owner takes goods back from a paid grocery bill on the screen.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SOAP = { position: 1, productId: 7, name: 'Lifebuoy Soap', unit: 'pack', quantity: 3, returned: 1, left: 2, price: 40, net: 108 };
const RICE = { position: 2, productId: 8, name: 'Kolam Rice loose', unit: 'kg', quantity: 2.5, returned: 0, left: 2.5, price: 60, net: 135 };
const BILL = { saleId: 31, number: 12, paidAt: '2026-12-15T05:30:00Z', total: 243, cash: 143, upi: 100, upiLeft: 64, lines: [SOAP, RICE], returns: [], khata: 0, khataLeft: 0 };
const ROW = { id: 5, saleNumber: 11, amount: 36, refund: 'upi', reason: 'Damaged', lineCount: 1, createdAt: '2026-12-15T06:00:00Z', createdBy: 'owner' };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailReturnsPage /></ToastProvider></I18nProvider>);

describe('return helpers', () => {
  it('offers UPI and khata only while some is left on the bill', () => {
    expect(refundsFor(BILL)).toEqual(['cash', 'upi']);
    expect(refundsFor({ ...BILL, upiLeft: 0 })).toEqual(['cash']);
    expect(refundsFor({ ...BILL, upiLeft: 0, khata: 80, khataLeft: 80 })).toEqual(['cash', 'khata']);
    expect(refundsFor({ ...BILL, khataLeft: undefined })).toEqual(['cash', 'upi']);
  });

  it('works out about how much a line gives back', () => {
    expect(lineBack(SOAP, 1)).toBe(36);
    expect(lineBack(RICE, 1.255)).toBe(67.77);
    expect(lineBack({ ...SOAP, quantity: 0 }, 1)).toBe(0);
  });

  it('builds the body from typed quantities, skipping empty and 0 lines', () => {
    expect(returnBody(BILL, { 1: '1', 2: '' }, 'upi', ' Damaged ')).toEqual({ body: { lines: [{ position: 1, quantity: 1 }], refund: 'upi', reason: 'Damaged' } });
    expect(returnBody(BILL, { 1: '0', 2: '1.255' }, 'cash', 'Insects')).toEqual({ body: { lines: [{ position: 2, quantity: 1.255 }], refund: 'cash', reason: 'Insects' } });
  });

  it('refuses no reason, a refund the bill cannot take, nothing typed and too much (negative)', () => {
    expect(returnBody(BILL, { 1: '1' }, 'cash', ' ')).toEqual({ error: 'retail.returns.reasonNeeded' });
    expect(returnBody(BILL, { 1: '1' }, 'cash', 'x'.repeat(81))).toEqual({ error: 'retail.returns.reasonLong' });
    expect(returnBody(BILL, { 1: '1' }, 'khata', 'Damaged')).toEqual({ error: 'retail.returns.pickRefund' });
    expect(returnBody(BILL, { 1: '1' }, 'card', 'Damaged')).toEqual({ error: 'retail.returns.pickRefund' });
    expect(returnBody(BILL, {}, 'cash', 'Damaged')).toEqual({ error: 'retail.returns.noLines' });
    expect(returnBody(BILL, { 1: '3' }, 'cash', 'Damaged')).toEqual({ error: 'retail.returns.tooMany', vars: { line: 1, name: 'Lifebuoy Soap', left: '2' } });
    expect(returnBody(BILL, { 1: '1.5' }, 'cash', 'Damaged')).toEqual({ error: 'retail.stock.whole', vars: { line: 1, name: 'Lifebuoy Soap' } });
    expect(returnBody(BILL, { 2: 'abc' }, 'cash', 'Damaged').error).toBe('retail.stock.numbersOnly');
  });
});

// GAP02b (Mahesh, 15 Dec 2026): bill numbers like INV/26-27/5 start again every April.
describe('bill numbers with a year', () => {
  it('reads the count alone, the year and count, or the whole printed number', () => {
    expect(readBillNumber('5')).toEqual({ number: 5, year: null });
    expect(readBillNumber(' 26-27/5 ')).toEqual({ number: 5, year: 2026 });
    expect(readBillNumber('INV/25-26/123')).toEqual({ number: 123, year: 2025 });
    expect(readBillNumber('grc/99-00/7')).toEqual({ number: 7, year: 2099 });
    expect(billUrl(5, null)).toBe('/api/retail/returns/bill/5');
    expect(billUrl(5, 2025)).toBe('/api/retail/returns/bill/5?year=2025');
  });

  it('refuses words, 0, years that do not follow each other and too many digits (negative)', () => {
    for (const typed of ['', 'abc', '12a', '0', '26-28/5', '26-27/', 'ABCD/26-27/5', '2026-27/5', '1234567890', '26/27/5', null, undefined]) {
      expect(readBillNumber(typed)).toBeNull();
    }
  });
});

describe('RetailReturnsPage', () => {
  it('lists returns with how the money went back', async () => {
    mockApi({ 'GET /api/retail/returns': () => [200, [ROW]] });
    show();
    const row = await screen.findByTestId('retail-return-5');
    expect(row).toHaveTextContent('Bill 11 (1 lines)');
    expect(row).toHaveTextContent('UPI');
    expect(row).toHaveTextContent('₹36.00');
  });

  it('shows the empty message and the server message when the role is refused (negative)', async () => {
    mockApi({ 'GET /api/retail/returns': () => [200, []] });
    show();
    expect(await screen.findByText('No returns yet.')).toBeInTheDocument();
    cleanup();
    mockApi({ 'GET /api/retail/returns': () => [403, { message: 'Only the owner or manager can take returns.' }] });
    show();
    expect(await screen.findByText('Only the owner or manager can take returns.')).toBeInTheDocument();
  });

  it('finds a bill, takes one soap back by UPI and goes back to the list', async () => {
    let listed = [];
    const calls = mockApi({
      'GET /api/retail/returns': () => [200, listed],
      'GET /api/retail/returns/bill/12': () => [200, BILL],
      'POST /api/retail/returns/bill/12': (_, body) => {
        listed = [{ ...ROW, id: 6, saleNumber: 12 }];
        return [201, { id: 6, saleNumber: 12, amount: 36, refund: body.refund, reason: body.reason, lines: [] }];
      },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take a return' }));
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find bill' }));
    expect(await screen.findByTestId('retail-return-bill')).toHaveTextContent('Bill 12');
    expect(screen.getByText('Up to ₹64.00 can go back by UPI.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Off the khata')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quantity of Lifebuoy Soap that came back'), { target: { value: '1' } });
    expect(screen.getByTestId('retail-return-about')).toHaveTextContent('About ₹36.00 back');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Damaged' } });
    fireEvent.click(screen.getByLabelText('UPI'));
    fireEvent.click(screen.getByRole('button', { name: 'Save return' }));
    expect(await screen.findByText('Bill 12: send ₹36.00 back by UPI.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/returns/bill/12').body).toEqual({ lines: [{ position: 1, quantity: 1 }], refund: 'upi', reason: 'Damaged' });
    expect(await screen.findByTestId('retail-return-6')).toBeInTheDocument();
  });

  it('finds last year\'s bill by its printed number and sends the year with the return', async () => {
    const old = { ...BILL, number: 7, billNo: 'INV/25-26/7', year: 2025 };
    const calls = mockApi({
      'GET /api/retail/returns': () => [200, []],
      'GET /api/retail/returns/bill/7': (url) => (url.endsWith('?year=2025') ? [200, old] : [404, { message: 'No paid grocery bill has this number at this shop.' }]),
      'POST /api/retail/returns/bill/7': (_, body) => [201, { id: 9, saleNumber: 7, amount: 36, refund: body.refund, reason: body.reason, lines: [] }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take a return' }));
    expect(screen.getByText('The bill number is printed at the top of the receipt. For a bill from last year, type the year too, like 25-26/5.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: 'INV/25-26/7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find bill' }));
    expect(await screen.findByTestId('retail-return-bill')).toHaveTextContent('Bill INV/25-26/7');
    expect(calls.find((c) => c.key === 'GET /api/retail/returns/bill/7').url).toBe('/api/retail/returns/bill/7?year=2025');
    fireEvent.change(screen.getByLabelText('Quantity of Lifebuoy Soap that came back'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Damaged' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save return' }));
    expect(await screen.findByText('Bill 7: give ₹36.00 back in cash.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/returns/bill/7').url).toBe('/api/retail/returns/bill/7?year=2025');
  });

  it('asks again when the year is typed wrong, without asking the server (negative)', async () => {
    const calls = mockApi({ 'GET /api/retail/returns': () => [200, []] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take a return' }));
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: '25-27/7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find bill' }));
    expect(screen.getByText('Type the bill number as on the receipt, like 5 or 26-27/5.')).toHaveAttribute('role', 'status');
    expect(calls.filter((c) => c.key.includes('/bill/'))).toHaveLength(0);
  });

  it('checks before sending and shows the server message (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/returns': () => [200, []],
      'GET /api/retail/returns/bill/12': () => [200, BILL],
      'POST /api/retail/returns/bill/12': () => [400, { message: 'Line 1: only 2 of Lifebuoy Soap can still be returned.' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take a return' }));
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find bill' }));
    await screen.findByTestId('retail-return-bill');
    fireEvent.change(screen.getByLabelText('Quantity of Lifebuoy Soap that came back'), { target: { value: '1.5' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Damaged' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save return' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Lifebuoy Soap: Pieces and packs are counted in whole numbers.');
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
    fireEvent.change(screen.getByLabelText('Quantity of Lifebuoy Soap that came back'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save return' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Line 1: only 2 of Lifebuoy Soap can still be returned.'));
  });

  it('says so when no paid bill has the number, and refuses words (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/returns': () => [200, []],
      'GET /api/retail/returns/bill/99': () => [404, { message: 'No paid grocery bill has this number at this shop.' }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take a return' }));
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find bill' }));
    expect(screen.getByText('Type the bill number as on the receipt, like 5 or 26-27/5.')).toHaveAttribute('role', 'status');
    expect(calls.filter((c) => c.key.includes('/bill/'))).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find bill' }));
    expect(await screen.findByText('No paid grocery bill has this number at this shop.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save return' })).not.toBeInTheDocument();
  });

  it('offers the khata for a khata bill', async () => {
    mockApi({
      'GET /api/retail/returns': () => [200, []],
      'GET /api/retail/returns/bill/12': () => [200, { ...BILL, upiLeft: 0, khata: 120, khataLeft: 120 }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take a return' }));
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find bill' }));
    expect(await screen.findByLabelText('Off the khata')).toBeInTheDocument();
    expect(screen.queryByLabelText('UPI')).not.toBeInTheDocument();
    expect(screen.getByText('Up to ₹120.00 can come off the khata.')).toBeInTheDocument();
  });
});
