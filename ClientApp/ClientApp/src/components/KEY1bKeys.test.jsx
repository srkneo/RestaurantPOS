// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import { CapabilityProvider } from '../CapabilityContext';
import FormDialog from '../ui/FormDialog';
import { HELP } from '../about/helpContent';
import BillDialog from './BillDialog';
import OrderHistory from './OrderHistory';
import ItemOptionsDialog from './ItemOptionsDialog';
import WeightDialog, { quickAmountIndex } from './WeightDialog';
import GlobalKeys from './GlobalKeys';
import ShortcutHelpDialog from './ShortcutHelpDialog';
import { billKeyAction, orderKeyAction, navKeyTarget } from './dialogKeys';

// KEY1b (Mahesh, 11 Dec): windows, bill window, Orders page and Alt page keys do what their buttons do; typing in a box
// is never taken as a key; Alt keys follow the role and the business's features.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const box = (id, tag = 'input', type) => {
  const el = document.createElement(tag);
  if (id) el.id = id;
  if (type) el.setAttribute('type', type);
  document.body.appendChild(el);
  return el;
};
const ev = (key, target, extra = {}) => ({ key, target, ...extra });
const press = (key, target = document.activeElement ?? document.body, extra = {}) => fireEvent.keyDown(target, { key, ...extra });

describe('KEY1b key maps', () => {
  it('bill window: letters, digits and Enter outside a text box; typing in a box is never a key', () => {
    const body = document.body;
    expect(billKeyAction(ev('c', body))).toBe('cash');
    expect(billKeyAction(ev('U', body))).toBe('upi');
    expect(billKeyAction(ev('p', body))).toBe('print');
    expect(billKeyAction(ev('w', body))).toBe('whatsapp');
    expect(billKeyAction(ev('d', body))).toBe('discount');
    expect(billKeyAction(ev('5', body))).toBe('digit:5');
    expect(billKeyAction(ev('Enter', body))).toBe('main');
    expect(billKeyAction(ev('Enter', box('bill-tendered')))).toBe('main');
    expect(billKeyAction(ev('Enter', box('wa-phone-input', 'input', 'tel')))).toBe('main');
    expect(billKeyAction(ev('Escape', box('bill-reference')))).toBe('close');
    // negative: text boxes, buttons, modifier keys and unknown keys
    expect(billKeyAction(ev('c', box('bill-reference')))).toBeNull();
    expect(billKeyAction(ev('5', box('tip-amount')))).toBeNull();
    expect(billKeyAction(ev('Enter', box('tip-waiter')))).toBeNull();
    expect(billKeyAction(ev('Enter', box(null, 'button')))).toBeNull();
    expect(billKeyAction(ev('c', body, { ctrlKey: true }))).toBeNull();
    expect(billKeyAction(ev('p', body, { altKey: true }))).toBeNull();
    expect(billKeyAction(ev('x', body))).toBeNull();
  });

  it('orders page: arrows from the search box and between rows, Enter or B bill, H done only on a row', () => {
    const table = document.createElement('table');
    table.innerHTML = '<tbody><tr data-order-id="1" tabindex="0"><td><button type="button">Bill</button></td></tr></tbody>';
    document.body.appendChild(table);
    const row = table.querySelector('tr');
    const button = row.querySelector('button');
    const search = box('orders-search', 'input', 'search');
    expect(orderKeyAction(ev('ArrowDown', search))).toBe('next');
    expect(orderKeyAction(ev('ArrowDown', document.body))).toBe('next');
    expect(orderKeyAction(ev('ArrowDown', row))).toBe('next');
    expect(orderKeyAction(ev('ArrowUp', row))).toBe('prev');
    expect(orderKeyAction(ev('Enter', row))).toBe('bill');
    expect(orderKeyAction(ev('b', row))).toBe('bill');
    expect(orderKeyAction(ev('H', button))).toBe('done');
    // negative
    expect(orderKeyAction(ev('Enter', button))).toBeNull();
    expect(orderKeyAction(ev('b', document.body))).toBeNull();
    expect(orderKeyAction(ev('h', search))).toBeNull();
    expect(orderKeyAction(ev('ArrowUp', search))).toBeNull();
    expect(orderKeyAction(ev('b', row, { ctrlKey: true }))).toBeNull();
  });

  it('Alt+P / O / K / R open only the pages the role and the plan have', () => {
    const all = () => true;
    const noKitchen = (key) => key !== 'kitchen-screen';
    const alt = (code, key) => ({ altKey: true, code, key });
    expect(navKeyTarget(alt('KeyP', 'p'), ['cashier'], all)).toBe('/pos');
    expect(navKeyTarget(alt('KeyO', 'o'), ['cashier'], all)).toBe('/orders');
    expect(navKeyTarget(alt('KeyK', 'k'), ['manager'], all)).toBe('/kitchen');
    expect(navKeyTarget(alt('KeyR', 'r'), ['admin'], all)).toBe('/admin/reports');
    expect(navKeyTarget(alt('KeyP', 'π'), ['waiter'], all)).toBe('/pos');
    // negative: role, feature switched off, no Alt, extra modifier, browser Alt keys, nobody signed in
    expect(navKeyTarget(alt('KeyO', 'o'), ['waiter'], all)).toBeNull();
    expect(navKeyTarget(alt('KeyR', 'r'), ['cashier'], all)).toBeNull();
    expect(navKeyTarget(alt('KeyK', 'k'), ['manager'], noKitchen)).toBeNull();
    expect(navKeyTarget(alt('KeyK', 'k'), ['cashier'], all)).toBeNull();
    expect(navKeyTarget({ key: 'p', code: 'KeyP' }, ['admin'], all)).toBeNull();
    expect(navKeyTarget({ ...alt('KeyP', 'p'), ctrlKey: true }, ['admin'], all)).toBeNull();
    expect(navKeyTarget(alt('KeyF', 'f'), ['admin'], all)).toBeNull();
    expect(navKeyTarget(alt('KeyP', 'p'), [], all)).toBeNull();
  });

  it('How much? quick amounts: Alt+1 to Alt+8 anywhere, 1 to 8 outside the amount box', () => {
    const amount = box('weight-amount', 'input', 'number');
    expect(quickAmountIndex({ altKey: true, code: 'Digit2', key: '2', target: amount })).toBe(1);
    expect(quickAmountIndex({ key: '3', target: document.body })).toBe(2);
    expect(quickAmountIndex({ key: '3', target: amount })).toBe(-1);
    expect(quickAmountIndex({ altKey: true, code: 'Digit9', key: '9', target: document.body })).toBe(-1);
    expect(quickAmountIndex({ key: '0', target: document.body })).toBe(-1);
    expect(quickAmountIndex({ ctrlKey: true, key: '1', target: document.body })).toBe(-1);
  });
});

const BILL = { id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', total: 105, discount: 0, amountPaid: 0, amountDue: 105, version: 1, payments: [] };

function billApi({ bill = BILL } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'cashier@test.local', roles: ['cashier'] }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
    if (url === '/api/orders/3/bill' && method === 'GET') {
      return bill ? { ok: true, status: 200, json: async () => bill } : { ok: false, status: 404, json: async () => ({}) };
    }
    if (url === '/api/orders/3/bill' && method === 'POST') return { ok: true, status: 201, json: async () => ({ ...BILL, discount: 10, total: 95, amountDue: 95 }) };
    if (url === '/api/bills/7/payments' && method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ ...BILL, status: 'Paid', amountPaid: 105, amountDue: 0, version: 2, payments: [{ id: 1, method: 'Cash', amount: 105, change: 95 }] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderBill = (onClose = vi.fn()) => {
  render(
    <I18nProvider initialLang="en">
      <AuthProvider>
        <ToastProvider>
          <BillDialog orderId={3} onClose={onClose} />
        </ToastProvider>
      </AuthProvider>
    </I18nProvider>,
  );
  return onClose;
};
const posts = (calls, url) => calls.filter((c) => c.url === url && c.method === 'POST').map((c) => c.body);

describe('KEY1b bill window', () => {
  it('takes the focus; U and C switch the method, a digit starts Cash received, Enter records the payment', async () => {
    const calls = billApi();
    renderBill();
    await screen.findByRole('button', { name: 'Record payment' }, { timeout: 5000 });
    // FOCUS1: the cursor starts in Cash received; the letters still work there.
    await waitFor(() => expect(document.getElementById('bill-tendered')).toHaveFocus());
    press('u');
    expect(screen.getByRole('button', { name: 'UPI' })).toHaveAttribute('aria-pressed', 'true');
    press('c');
    expect(screen.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'true');
    press('2', document.body);
    const cash = document.getElementById('bill-tendered');
    expect(cash).toHaveFocus();
    expect(cash).toHaveValue('2');
    fireEvent.change(cash, { target: { value: '200' } });
    press('Enter', cash);
    await waitFor(() => expect(posts(calls, '/api/bills/7/payments')).toHaveLength(1));
    expect(posts(calls, '/api/bills/7/payments')[0]).toMatchObject({ method: 'Cash', amount: 105, tendered: 200 });
    expect(await screen.findByText('Paid in full')).toBeInTheDocument();
  });

  it('letters and digits typed in a box stay text; Esc closes the window', async () => {
    const calls = billApi();
    const onClose = renderBill();
    await screen.findByRole('button', { name: 'Record payment' }, { timeout: 5000 });
    const amount = document.getElementById('bill-amount');
    press('u', amount);
    expect(screen.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'true');
    press('5', amount);
    expect(document.getElementById('bill-tendered')).toHaveValue('');
    press('p', amount);
    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(posts(calls, '/api/bills/7/payments')).toHaveLength(0);
  });

  it('D opens the discount box before the bill is made and Enter makes the bill', async () => {
    const calls = billApi({ bill: null });
    renderBill();
    await screen.findByRole('button', { name: 'Make bill' }, { timeout: 5000 });
    // FOCUS1: the cursor starts in the coupon box, where letters are text; D works outside a box.
    await waitFor(() => expect(document.getElementById('bill-coupon')).toHaveFocus());
    press('d');
    expect(document.getElementById('bill-discount')).toBeNull();
    press('c', document.body);
    press('d', document.body);
    await waitFor(() => expect(document.getElementById('bill-discount')).toHaveFocus());
    fireEvent.change(document.getElementById('bill-discount'), { target: { value: '10' } });
    press('Enter', document.getElementById('bill-discount'));
    await waitFor(() => expect(posts(calls, '/api/orders/3/bill')).toHaveLength(1));
    expect(posts(calls, '/api/orders/3/bill')[0]).toEqual({ discountAmount: 10 });
  });
});

describe('KEY1b windows', () => {
  it('a form window takes the focus, Enter presses the main button but not while it is off, Esc cancels', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const view = render(
      <I18nProvider><FormDialog open title="Edit" submitLabel="Save" onSubmit={onSubmit} onCancel={onCancel}><textarea aria-label="Note" /></FormDialog></I18nProvider>,
    );
    const form = screen.getByRole('dialog', { name: 'Edit' });
    // KEY3: the cursor starts in the first box of the window.
    expect(screen.getByLabelText('Note')).toHaveFocus();
    press('Enter', form);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    press('Enter', screen.getByLabelText('Note'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    view.rerender(
      <I18nProvider><FormDialog open title="Edit" submitLabel="Save" submitDisabled onSubmit={onSubmit} onCancel={onCancel}><textarea aria-label="Note" /></FormDialog></I18nProvider>,
    );
    press('Enter', form);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    press('Escape', form);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('sizes window: 2 picks the second size, a sold-out size is skipped, Enter adds', () => {
    const onAdd = vi.fn();
    const item = {
      id: 9, name: 'Pizza', price: 200, addOns: [], groups: [], variants: [
        { id: 1, name: 'Small', price: 200, isAvailable: true },
        { id: 2, name: 'Large', price: 350, isAvailable: true },
        { id: 3, name: 'Family', price: 500, isAvailable: false },
      ],
    };
    render(<I18nProvider><ItemOptionsDialog item={item} onCancel={vi.fn()} onAdd={onAdd} /></I18nProvider>);
    const large = screen.getByRole('button', { name: /^Large/ });
    press('2');
    expect(large).toHaveAttribute('aria-pressed', 'true');
    press('3');
    expect(large).toHaveAttribute('aria-pressed', 'true');
    press('Enter');
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 9, variantId: 2, price: 350 }));
  });

  it('How much?: Enter in the box adds the typed amount, Alt+2 the second quick amount, typing is not a key, Esc cancels', () => {
    const onAdd = vi.fn();
    const onCancel = vi.fn();
    render(<I18nProvider><WeightDialog item={{ id: 4, name: 'Paneer', price: 400, sellUnit: 'kg' }} onAdd={onAdd} onCancel={onCancel} /></I18nProvider>);
    const amount = screen.getByLabelText('Amount in kg');
    fireEvent.change(amount, { target: { value: '1.5' } });
    press('Enter', amount);
    expect(onAdd).toHaveBeenLastCalledWith(1.5);
    press('2', amount, { altKey: true, code: 'Digit2' });
    expect(onAdd).toHaveBeenLastCalledWith(0.5);
    press('7', amount);
    press('9', amount, { altKey: true, code: 'Digit9' });
    expect(onAdd).toHaveBeenCalledTimes(2);
    press('Escape', amount);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('F1 window links to the full list; every language has the Keyboard shortcuts help page', () => {
    render(<I18nProvider><ShortcutHelpDialog open keys={[]} hints={false} onHints={vi.fn()} onClose={vi.fn()} /></I18nProvider>);
    expect(screen.getByRole('link', { name: /Keyboard shortcuts/ })).toHaveAttribute('href', '/help#help-keys');
    for (const lang of ['en', 'gu', 'hi']) expect(HELP[lang].map((s) => s.id)).toContain('keys');
    expect(HELP.en.find((s) => s.id === 'keys').steps.join(' ')).toContain('Alt+O');
  });
});

const ORDERS = [
  { id: 1, tokenNumber: 11, tableId: 2, table: { id: 2, tableNumber: '2' }, orderType: 'DineIn', status: 'Ready', version: 3, createdAt: '2026-12-11T07:00:00Z', items: [{ quantity: 1, itemName: 'Tea', unitPrice: 20 }] },
  { id: 2, tokenNumber: 12, orderType: 'Takeaway', customerName: 'Ravi', status: 'Received', version: 1, createdAt: '2026-12-11T06:00:00Z', items: [{ quantity: 1, itemName: 'Samosa', unitPrice: 15 }] },
];

describe('KEY1b Orders page', () => {
  it('Down from the search box picks the first order, arrows move, Enter opens the bill, H hands over; keys typed in the search box are text', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      const method = options?.method ?? 'GET';
      calls.push({ url, method });
      if (url === '/api/orders' && method === 'GET') return { ok: true, status: 200, json: async () => ORDERS };
      if (url === '/api/orders/1/status' && method === 'PUT') return { ok: true, status: 200, json: async () => ({}) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    render(<MemoryRouter><I18nProvider><ToastProvider><OrderHistory /></ToastProvider></I18nProvider></MemoryRouter>);
    await screen.findByText('1 x Tea', {}, { timeout: 5000 });
    const puts = () => calls.filter((c) => c.url === '/api/orders/1/status' && c.method === 'PUT');
    const search = document.getElementById('orders-search');
    press('b', search);
    press('h', search);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(puts()).toHaveLength(0);

    press('ArrowDown', search);
    const rows = document.querySelectorAll('tr[data-order-id]');
    expect(rows[0]).toHaveFocus();
    press('ArrowDown', rows[0]);
    expect(rows[1]).toHaveFocus();
    press('ArrowUp', rows[1]);
    expect(rows[0]).toHaveFocus();

    press('Enter', rows[1]);
    expect(await screen.findByRole('dialog', { name: 'Bill' })).toBeInTheDocument();
    press('h', rows[0]);
    expect(puts()).toHaveLength(0);
    press('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    press('h', rows[0]);
    await waitFor(() => expect(puts()).toHaveLength(1));
  });
});

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

describe('KEY1b Alt page keys', () => {
  it('Alt+P opens the POS and Alt+O the Orders page; Alt+R does nothing for a cashier; nothing while a window is open', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'cashier@test.local', roles: ['cashier'] }) };
      if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    render(
      <MemoryRouter initialEntries={['/orders']}>
        <I18nProvider><AuthProvider><CapabilityProvider><GlobalKeys /><Where /></CapabilityProvider></AuthProvider></I18nProvider>
      </MemoryRouter>,
    );
    const alt = (code) => fireEvent.keyDown(document.body, { key: code.slice(3).toLowerCase(), code, altKey: true });
    const where = () => screen.getByTestId('where');
    await waitFor(() => {
      alt('KeyP');
      expect(where()).toHaveTextContent('/pos');
    }, { timeout: 5000 });
    alt('KeyR');
    expect(where()).toHaveTextContent('/pos');
    alt('KeyO');
    expect(where()).toHaveTextContent('/orders');
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    alt('KeyP');
    expect(where()).toHaveTextContent('/orders');
  });
});
