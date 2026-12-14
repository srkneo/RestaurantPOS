// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';
import SettingsPage from '../admin/SettingsPage';
import BillReceipt from '../print/BillReceipt';
import KotTicket from '../print/KotTicket';
import { deliveryMobile, deliveryAddressOk, deliveryReady } from './deliveryRules';
import { orderWhere } from './orderWhere';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// DLV1b (Mahesh, 13 Dec 2026): Delivery on the POS, in settings, on the order list, the KOT and the bill.
const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'DineIn',
  takeawayNeedsName: true, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};

function mockPos({ settings = { ...SETTINGS, deliveryEnabled: true }, lastAddress = null } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/menuitems') return { ok: true, status: 200, json: async () => [{ id: 3, name: 'Thali', price: 199, category: 'Meals', isVeg: true }] };
    if (url === '/api/tables') return { ok: true, status: 200, json: async () => [{ id: 1, tableNumber: '1' }] };
    if (url === '/api/store/settings') return { ok: true, status: 200, json: async () => settings };
    if (String(url).startsWith('/api/orders/last-address')) {
      return lastAddress ? { ok: true, status: 200, json: async () => lastAddress } : { ok: true, status: 204, json: async () => { throw new Error('no body'); } };
    }
    if (url === '/api/orders' && options?.method === 'POST') return { ok: true, status: 200, json: async () => ({ message: 'Order placed', orderId: 9, tokenNumber: 7 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderPos = (entry = '/pos') => render(
  <MemoryRouter initialEntries={[entry]}><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);

const posted = (calls) => calls.filter((c) => c.url === '/api/orders' && c.options?.method === 'POST');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('delivery rules', () => {
  it('accepts a 10-digit mobile with +91, 91, 0, spaces or dashes', () => {
    expect(deliveryMobile('+91 98250 12345')).toBe('9825012345');
    expect(deliveryMobile('919825012345')).toBe('9825012345');
    expect(deliveryMobile('09825-012345')).toBe('9825012345');
    expect(deliveryMobile('6000000000')).toBe('6000000000');
  });

  it('refuses short, long, landline-like or empty numbers (negative)', () => {
    expect(deliveryMobile('98250')).toBeNull();
    expect(deliveryMobile('1234567890')).toBeNull();
    expect(deliveryMobile('5825012345')).toBeNull();
    expect(deliveryMobile('98250123456')).toBeNull();
    expect(deliveryMobile('')).toBeNull();
    expect(deliveryMobile(null)).toBeNull();
  });

  it('needs an address of 5 to 300 characters and all three details', () => {
    expect(deliveryAddressOk('12 Station Road')).toBe(true);
    expect(deliveryAddressOk('  Ana ')).toBe(false);
    expect(deliveryAddressOk('A'.repeat(301))).toBe(false);
    expect(deliveryReady({ customerName: 'Asha', customerPhone: '9825012345', deliveryAddress: '12 Station Road' })).toBe(true);
    expect(deliveryReady({ customerName: ' ', customerPhone: '9825012345', deliveryAddress: '12 Station Road' })).toBe(false);
  });

  it('names a delivery order on the order list', () => {
    const t = (key, vars) => (key === 'pos.deliveryName' ? `Delivery · ${vars.name}` : key === 'pos.delivery' ? 'Delivery' : key);
    expect(orderWhere(t, { orderType: 'Delivery', customerName: 'Asha' })).toBe('Delivery · Asha');
    expect(orderWhere(t, { orderType: 'Delivery', customerName: '' })).toBe('Delivery');
  });
});

describe('POS delivery', () => {
  it('shows no Delivery button until the owner turns it on (negative)', async () => {
    mockPos({ settings: SETTINGS });
    renderPos();
    expect(await screen.findByRole('button', { name: 'Add Thali' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Takeaway' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delivery' })).not.toBeInTheDocument();
  });

  it('a delivery link does nothing while delivery is off (negative)', async () => {
    mockPos({ settings: SETTINGS });
    renderPos('/pos?type=Delivery');
    expect(await screen.findByRole('button', { name: 'Add Thali' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Delivery address')).not.toBeInTheDocument();
  });

  it('refuses to place a delivery order without name, mobile and address (negative)', async () => {
    const calls = mockPos();
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Delivery' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Thali' }));
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText('Mobile (10 digits)'), { target: { value: '98250' } });
    fireEvent.change(screen.getByLabelText('Delivery address'), { target: { value: '12 Station Road, Anand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText("Enter the customer's name, 10-digit mobile and address for delivery.")).toBeInTheDocument();
    expect(posted(calls)).toHaveLength(0);
  });

  it('fills the last address for a known mobile and sends a delivery order', async () => {
    const calls = mockPos({ lastAddress: { customerName: 'Asha Patel', deliveryAddress: '12 Station Road, Anand' } });
    renderPos('/pos?type=Delivery');
    const phone = await screen.findByLabelText('Mobile (10 digits)');
    expect(screen.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(phone, { target: { value: '+91 98250 12345' } });
    fireEvent.blur(phone);
    await waitFor(() => expect(screen.getByLabelText('Delivery address')).toHaveValue('12 Station Road, Anand'));
    expect(screen.getByLabelText('Customer name')).toHaveValue('Asha Patel');
    expect(calls.some((c) => c.url === '/api/orders/last-address?phone=9825012345')).toBe(true);

    fireEvent.click(await screen.findByRole('button', { name: 'Add Thali' }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Order placed. Token 7')).toBeInTheDocument();
    const body = JSON.parse(posted(calls).at(-1).options.body);
    expect(body).toMatchObject({ orderType: 'Delivery', table: null, customerName: 'Asha Patel', customerPhone: '+91 98250 12345', deliveryAddress: '12 Station Road, Anand' });
  });

  it('keeps what the cashier typed and asks nothing for an unknown or bad mobile (negative)', async () => {
    const calls = mockPos();
    renderPos('/pos?type=Delivery');
    const phone = await screen.findByLabelText('Mobile (10 digits)');
    fireEvent.change(phone, { target: { value: '12345' } });
    fireEvent.blur(phone);
    expect(calls.some((c) => String(c.url).startsWith('/api/orders/last-address'))).toBe(false);
    fireEvent.change(phone, { target: { value: '9000000001' } });
    fireEvent.blur(phone);
    await waitFor(() => expect(calls.some((c) => c.url === '/api/orders/last-address?phone=9000000001')).toBe(true));
    expect(screen.getByLabelText('Delivery address')).toHaveValue('');
  });

  it('a takeaway order sends no delivery address', async () => {
    const calls = mockPos();
    renderPos('/pos?type=Takeaway');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Thali' }));
    expect(screen.queryByLabelText('Delivery address')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Order placed. Token 7')).toBeInTheDocument();
    expect('deliveryAddress' in JSON.parse(posted(calls).at(-1).options.body)).toBe(false);
  });
});

describe('Settings delivery switch', () => {
  it('turns delivery on and offers it as the first order type', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (url === '/api/admin/settings/outlet-type') return { ok: true, status: 200, json: async () => ({ outletType: 'restaurant', name: 'Restaurant' }) };
      if (options?.method === 'PUT') return { ok: true, status: 200, json: async () => JSON.parse(options.body) };
      return { ok: true, status: 200, json: async () => ({ ...SETTINGS, deliveryEnabled: false }) };
    }));
    render(<I18nProvider><ToastProvider><SettingsPage /></ToastProvider></I18nProvider>);
    const box = await screen.findByLabelText('Delivery orders');
    expect(box).not.toBeChecked();
    expect(screen.queryByRole('option', { name: 'Delivery' })).not.toBeInTheDocument();
    fireEvent.click(box);
    fireEvent.change(screen.getByLabelText('POS starts with'), { target: { value: 'Delivery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const sent = JSON.parse(calls.find((c) => c.options?.method === 'PUT').options.body);
    expect(sent.deliveryEnabled).toBe(true);
    expect(sent.defaultOrderType).toBe('Delivery');
  });
});

describe('Delivery on paper', () => {
  const ORDER = {
    id: 9, tokenNumber: 7, orderType: 'Delivery', customerName: 'Asha Patel', customerPhone: '9825012345',
    deliveryAddress: '12 Station Road, Anand', createdAt: '2026-12-13T06:30:00Z',
    items: [{ id: 1, itemName: 'Thali', quantity: 2 }],
  };

  it('the KOT says Delivery and carries the address', () => {
    render(<KotTicket order={ORDER} />);
    expect(screen.getByText('Delivery')).toBeInTheDocument();
    expect(screen.getByText('12 Station Road, Anand')).toBeInTheDocument();
  });

  it('a takeaway KOT shows no address (negative)', () => {
    render(<KotTicket order={{ ...ORDER, orderType: 'Takeaway', deliveryAddress: null }} />);
    expect(screen.getByText('Takeaway')).toBeInTheDocument();
    expect(screen.queryByText('12 Station Road, Anand')).not.toBeInTheDocument();
  });

  it('the bill shows where it goes and the mobile', () => {
    const bill = {
      id: 5, invoiceNumber: 'INV/26-27/000005', taxMode: 'None', issuedAt: '2026-12-13T06:30:00Z', status: 'Unpaid',
      orderLabel: 'Delivery', tokenNumber: 7, customerName: 'Asha Patel', customerPhone: '9825012345', deliveryAddress: '12 Station Road, Anand',
      itemsTotal: 398, discount: 0, taxableValue: 398, cgst: 0, sgst: 0, roundOff: 0, total: 398, amountDue: 398, printCount: 0,
      store: { restaurantName: 'Anand Thali House' },
      lines: [{ itemName: 'Thali', quantity: 2, unitPrice: 199, amount: 398 }], taxSummary: [], payments: [],
    };
    render(<BillReceipt bill={bill} />);
    const block = screen.getByTestId('deliver-to');
    expect(block).toHaveTextContent('Deliver to: 9825012345');
    expect(block).toHaveTextContent('12 Station Road, Anand');
  });
});
