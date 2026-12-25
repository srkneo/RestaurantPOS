// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailPurchasesPage, { today, priceOf, lineAmount, lineFor, purchaseBody } from './RetailPurchasesPage';

// RTL07d (Mahesh, 15 Dec 2026): the owner types a supplier bill; stock comes in.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOW = new Date(2026, 11, 15, 10, 0, 0);
const ATTA = { id: 7, name: 'Atta 5kg', unit: 'pack', mrp: 310, costPrice: 250 };
const SUGAR = { id: 8, name: 'Loose sugar', unit: 'kg', mrp: 60, costPrice: null };
const ROW = { id: 41, supplier: 'Shree Traders', billNo: 'ST-101', billDate: '2026-12-14T00:00:00Z', lineCount: 2, total: 1204.88, createdAt: '2026-12-14T08:00:00Z', createdBy: 'owner' };
const FORM = { supplier: ' Shree Traders ', billNo: ' ST-101 ', billDate: '2026-12-14', note: '' };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailPurchasesPage /></ToastProvider></I18nProvider>);

describe('purchase helpers', () => {
  it('gives today as a date box value and the line amount in rupees and paise', () => {
    expect(today(NOW)).toBe('2026-12-15');
    expect(today(new Date(2027, 0, 5))).toBe('2027-01-05');
    expect(lineAmount(1.255, 40)).toBe(50.2);
    expect(lineAmount(24, 45.5)).toBe(1092);
  });

  it('reads prices and refuses words, 0, too much and 3 decimals (negative)', () => {
    expect(priceOf('45.50', true)).toEqual({ value: 45.5 });
    expect(priceOf('', false)).toEqual({ value: null });
    expect(priceOf('', true)).toEqual({ error: 'retail.purchases.costNeeded' });
    expect(priceOf('abc', true)).toEqual({ error: 'retail.purchases.priceNumbers' });
    expect(priceOf('0', true)).toEqual({ error: 'retail.purchases.priceRange' });
    expect(priceOf('1000001', false)).toEqual({ error: 'retail.purchases.priceRange' });
    expect(priceOf('4.555', true)).toEqual({ error: 'retail.purchases.priceDecimals' });
  });

  it('fills a new line with the last cost price and the MRP', () => {
    expect(lineFor(ATTA)).toEqual({ productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: '1', costPrice: '250', mrp: '310' });
    expect(lineFor(SUGAR).costPrice).toBe('');
  });

  it('builds the body with trimmed text and an empty MRP as none', () => {
    const lines = [{ ...lineFor(ATTA), quantity: '24' }, { ...lineFor(SUGAR), quantity: '10.5', costPrice: '42', mrp: '' }];
    expect(purchaseBody(FORM, lines, NOW)).toEqual({ body: {
      supplier: 'Shree Traders', billNo: 'ST-101', billDate: '2026-12-14', note: null,
      lines: [{ productId: 7, quantity: 24, costPrice: 250, mrp: 310 }, { productId: 8, quantity: 10.5, costPrice: 42, mrp: null }],
    } });
  });

  it('refuses a missing supplier or bill number, a future date, no lines and bad lines (negative)', () => {
    const lines = [lineFor(ATTA)];
    expect(purchaseBody({ ...FORM, supplier: ' ' }, lines, NOW)).toEqual({ error: 'retail.purchases.supplierNeeded' });
    expect(purchaseBody({ ...FORM, billNo: '' }, lines, NOW)).toEqual({ error: 'retail.purchases.billNoNeeded' });
    expect(purchaseBody({ ...FORM, billNo: 'x'.repeat(41) }, lines, NOW)).toEqual({ error: 'retail.purchases.billNoLong' });
    expect(purchaseBody({ ...FORM, billDate: '2026-12-16' }, lines, NOW)).toEqual({ error: 'retail.purchases.future' });
    expect(purchaseBody(FORM, [], NOW)).toEqual({ error: 'retail.purchases.noLines' });
    expect(purchaseBody(FORM, [{ ...lineFor(ATTA), quantity: '1.5' }], NOW)).toEqual({ error: 'retail.stock.whole', vars: { line: 1 } });
    expect(purchaseBody(FORM, [lineFor(ATTA), { ...lineFor(SUGAR), costPrice: '' }], NOW)).toEqual({ error: 'retail.purchases.costNeeded', vars: { line: 2 } });
    expect(purchaseBody(FORM, [{ ...lineFor(ATTA), costPrice: '320' }], NOW)).toEqual({ error: 'retail.purchases.costAboveMrp', vars: { line: 1 } });
  });
});

describe('Supplier bills page', () => {
  it('lists the bills and searches by supplier or bill number', async () => {
    const calls = mockApi({ 'GET /api/retail/purchases': (url) => [200, url.includes('q=') ? [] : [ROW]] });
    show();
    const row = await screen.findByTestId('retail-purchase-41', {}, { timeout: 5000 });
    expect(row).toHaveTextContent('Shree Traders');
    expect(row).toHaveTextContent('ST-101');
    expect(row).toHaveTextContent('₹1204.88');
    expect(calls[0].url).toBe('/api/retail/purchases');
    fireEvent.change(screen.getByLabelText('Supplier or bill number'), { target: { value: ' ST-9 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('No supplier bill matches.')).toBeInTheDocument();
    expect(calls[calls.length - 1].url).toBe('/api/retail/purchases?q=ST-9');
  });

  it('enters a bill by scan and by name, refuses the same product twice and saves it', async () => {
    let list = [];
    const calls = mockApi({
      'GET /api/retail/purchases': () => [200, list],
      'GET /api/retail/products/code/8901': () => [200, ATTA],
      'GET /api/retail/products': () => [200, [SUGAR, { ...SUGAR, id: 9, name: 'Loose sugar fine' }]],
      'POST /api/retail/purchases': (url, body) => { list = [ROW]; return [201, { ...ROW, total: 6441, supplier: body.supplier, billNo: body.billNo }]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Enter supplier bill' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'Shree Traders' } });
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: 'ST-101' } });
    fireEvent.change(screen.getByLabelText('Scan or type a product'), { target: { value: '8901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByTestId('retail-purchase-line-7')).toHaveTextContent('Atta 5kg');
    fireEvent.change(screen.getByLabelText('Quantity of Atta 5kg'), { target: { value: '24' } });
    expect(screen.getByTestId('retail-purchase-total')).toHaveTextContent('Bill total: ₹6000.00');

    fireEvent.change(screen.getByLabelText('Scan or type a product'), { target: { value: '8901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Atta 5kg is already on the bill. Change its quantity.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Scan or type a product'), { target: { value: 'sugar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Loose sugar' }));
    fireEvent.change(screen.getByLabelText('Quantity of Loose sugar'), { target: { value: '10.5' } });
    fireEvent.change(screen.getByLabelText('Cost price of Loose sugar'), { target: { value: '42' } });
    expect(screen.getByTestId('retail-purchase-total')).toHaveTextContent('Bill total: ₹6441.00');
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByText('Bill ST-101 from Shree Traders saved: ₹6441.00.')).toBeInTheDocument();
    const post = calls.find((c) => c.key === 'POST /api/retail/purchases').body;
    expect(post).toMatchObject({ supplier: 'Shree Traders', billNo: 'ST-101', note: null });
    expect(post.lines).toEqual([{ productId: 7, quantity: 24, costPrice: 250, mrp: 310 }, { productId: 8, quantity: 10.5, costPrice: 42, mrp: 60 }]);
    expect(await screen.findByTestId('retail-purchase-41')).toBeInTheDocument();
  });

  it('checks the bill before sending and shows the duplicate bill message (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/purchases': () => [200, []],
      'GET /api/retail/products/code/8901': () => [200, ATTA],
      'GET /api/retail/products': () => [200, []],
      'POST /api/retail/purchases': () => [409, { message: "This supplier's bill is already entered. Open it from the purchase list." }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Enter supplier bill' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'Shree Traders' } });
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: 'ST-101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Add at least one product.');

    fireEvent.change(screen.getByLabelText('Scan or type a product'), { target: { value: 'xyz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('No product found for xyz. Add it under Grocery products first.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Scan or type a product'), { target: { value: '8901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(await screen.findByLabelText('Cost price of Atta 5kg'), { target: { value: '320' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Line 1: The cost price is more than the MRP. Check the bill.'));
    expect(calls.some((c) => c.key === 'POST /api/retail/purchases')).toBe(false);

    fireEvent.change(screen.getByLabelText('Cost price of Atta 5kg'), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("This supplier's bill is already entered. Open it from the purchase list."));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Atta 5kg' }));
    expect(screen.queryByTestId('retail-purchase-line-7')).not.toBeInTheDocument();
  });

  it('opens a bill with its lines', async () => {
    mockApi({
      'GET /api/retail/purchases': () => [200, [ROW]],
      'GET /api/retail/purchases/41': () => [200, { ...ROW, note: 'Paid cash', lines: [
        { productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: 2, costPrice: 250, mrp: 310, lineTotal: 500 },
        { productId: 8, name: 'Loose sugar', unit: 'kg', quantity: 16.76, costPrice: 42, mrp: null, lineTotal: 703.92 },
      ] }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill ST-101 from Shree Traders' }, { timeout: 5000 }));
    expect(await screen.findByTestId('retail-purchase-detail-8')).toHaveTextContent('16.760 Kg');
    expect(screen.getByTestId('retail-purchase-detail-7')).toHaveTextContent('₹500.00');
    expect(screen.getByRole('dialog')).toHaveTextContent('Paid cash');
    expect(screen.getByRole('dialog')).toHaveTextContent('Bill total: ₹1204.88');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the server message when grocery billing is not switched on (negative)', async () => {
    mockApi({ 'GET /api/retail/purchases': () => [403, { message: 'Grocery billing is not switched on for this shop.' }] });
    show();
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Grocery billing is not switched on for this shop.');
    expect(screen.queryByRole('button', { name: 'Enter supplier bill' })).not.toBeInTheDocument();
  });

  // SUPFIX1 (owner, 24 Dec 2026)
  it('cancels a wrong bill with a reason and opens it again, filled in', async () => {
    const bill = { ...ROW, note: null, lines: [{ productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: 240, costPrice: 250, mrp: 310, lineTotal: 60000, batchNo: 'B7', expiryDate: '2027-03-01' }] };
    const calls = mockApi({
      'GET /api/retail/purchases': () => [200, [ROW]],
      'GET /api/retail/purchases/41': () => [200, bill],
      'POST /api/retail/purchases/41/cancel': (url, body) => [200, { ...bill, cancelReason: body.reason }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill ST-101 from Shree Traders' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'This bill is wrong' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel it and type it again' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Write why the bill is cancelled.');
    fireEvent.change(screen.getByLabelText('What is wrong?'), { target: { value: '24, not 240' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel it and type it again' }));
    expect(await screen.findByLabelText('Quantity of Atta 5kg')).toHaveValue('240');
    expect(screen.getByDisplayValue('ST-101')).toBeInTheDocument();
    expect(screen.getByDisplayValue('B7')).toBeInTheDocument();
    expect(screen.getByDisplayValue('2026-12-14')).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith('/cancel')).body).toEqual({ reason: '24, not 240' });
  });

  it('a cancelled bill shows why; a bill of a purchase order has no such button (negative)', async () => {
    const bill = { ...ROW, note: null, lines: [], cancelReason: 'typed twice', cancelledBy: 'Meena' };
    mockApi({ 'GET /api/retail/purchases': () => [200, [{ ...ROW, cancelled: true }, { ...ROW, id: 42, billNo: 'ST-102' }]], 'GET /api/retail/purchases/41': () => [200, bill], 'GET /api/retail/purchases/42': () => [200, { ...ROW, id: 42, lines: [], orderId: 3 }] });
    show();
    expect(await screen.findByTestId('retail-purchase-41', {}, { timeout: 5000 })).toHaveTextContent('Cancelled');
    fireEvent.click(screen.getByRole('button', { name: 'Open bill ST-101 from Shree Traders' }));
    expect(await screen.findByText('Cancelled by Meena: typed twice')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open bill ST-102 from Shree Traders' }));
    await screen.findByText(/ST-102.*Shree Traders|Shree Traders.*ST-102/, { selector: 'h2' });
    expect(screen.queryByRole('button', { name: 'This bill is wrong' })).not.toBeInTheDocument();
  });
});
