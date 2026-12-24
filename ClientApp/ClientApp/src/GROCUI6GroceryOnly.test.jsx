// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import App from './AppRouter';
import { isFoodPage } from './CapabilityContext';

vi.mock('@microsoft/signalr', () => import('./test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] }, loading: false } }));
vi.mock('./AuthContext', () => ({ AuthProvider: ({ children }) => children, useAuth: () => auth.value }));

const GROCERY = ['simple-counter', 'shifts', 'expenses', 'retail'];
const FOOD = ['tables', 'kitchen-screen', 'tokens', 'shifts', 'expenses', 'stock'];
const SETTINGS = {
  dineInEnabled: false, takeawayEnabled: true, deliveryEnabled: false, defaultOrderType: 'Takeaway', takeawayNeedsName: false, simpleCounter: true, allowSupportAccess: true,
  businessDayStartHour: 4, maxItemQuantity: 99, packingCharge: 0, deliveryCharge: 0, openItemMaxPrice: 2000, menuTextSize: 'normal', touchSize: 'normal', timeZone: 'Asia/Kolkata', firstToken: 1,
};
const BILLING = {
  taxMode: 'Regular', pricesIncludeTax: true, specifiedPremises: false, billPrefix: 'INV', upiId: '', upiName: '', paperWidth: 80, printLanguage: 'en', logoOnBill: false, billQrOnBill: false,
  picturesOnBill: false, smallChangeLimit: 5,
};

function open(path, capabilities, extra = {}) {
  const sent = [];
  const routes = {
    '/api/me/capabilities': { capabilities }, '/api/licence/status': { required: false }, '/api/store/profile': { restaurantName: 'Demo Mart', outletName: 'Main' },
    '/api/admin/settings': SETTINGS, '/api/admin/settings/outlet-type': { outletType: 'grocery', name: 'Grocery store or supermarket' }, '/api/admin/billing-settings': BILLING,
    '/api/admin/store': { restaurantName: 'Demo Mart', outletName: 'Main', phone: '1' }, '/api/staff': [], '/api/retail/products': [{ id: 1, name: 'Salt', barcodes: [] }], '/api/retail/discounts': [],
    '/api/retail/offers': [], '/api/retail/sales/held': [], '/api/retail/store': { shopName: 'Demo Mart' }, ...extra,
  };
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (options?.method === 'PUT') sent.push({ url, body: JSON.parse(options.body) });
    const body = routes[String(url).split('?')[0]];
    return { ok: body !== undefined, status: body === undefined ? 404 : 200, headers: { get: () => null }, json: async () => body ?? {} };
  }));
  window.history.pushState({}, '', path);
  render(<App />);
  return sent;
}
const nav = async () => screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
const linksOf = async (group) => {
  const main = await nav();
  fireEvent.click(await within(main).findByRole('button', { name: group }, { timeout: 5000 }));
  return within(main).getAllByRole('link').map((l) => l.getAttribute('href'));
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] }, loading: false };
});

describe('GROCUI6 a grocery-only store sees nothing of the food part', () => {
  it('has its own menu names and no food pages in them', async () => {
    open('/account/security', GROCERY);
    const all = [...await linksOf('Products & stock'), ...await linksOf('Expenses & printer')];
    expect(all).toEqual(expect.arrayContaining(['/retail/products', '/retail/stock', '/expenses', '/printer', '/retail/reports']));
    expect(all.filter(isFoodPage)).toEqual([]);
    const main = await nav();
    for (const name of ['Menu & stock', 'Orders', 'Kitchen']) expect(within(main).queryByRole('button', { name })).not.toBeInTheDocument();
  });

  it('a restaurant keeps all of it', async () => {
    open('/account/security', FOOD);
    expect(await linksOf('Orders')).toEqual(expect.arrayContaining(['/pos', '/orders', '/day-close']));
    expect(await linksOf('Reports')).toEqual(expect.arrayContaining(['/reports/day', '/admin/reports', '/admin/analysis']));
    expect(await linksOf('Menu & stock')).toContain('/admin/menu');
  });

  it.each(['/pos', '/orders', '/day-close', '/admin/menu', '/admin/reports'])('%s opens the grocery counter instead', async (path) => {
    open(path, GROCERY);
    await waitFor(() => expect(window.location.pathname).toBe('/retail/billing'), { timeout: 5000 });
  });

  it('leaves the pages alone for other people: a kitchen login is not sent to a counter it may not open', async () => {
    auth.value = { user: { email: 'k@pos.local', roles: ['kitchen'] }, loading: false };
    open('/orders', GROCERY);
    await nav();
    expect(window.location.pathname).not.toBe('/retail/billing');
  });

  it('Settings: no order types, dishes or charges, and saving keeps their values', async () => {
    const sent = open('/admin/settings', GROCERY);
    expect(await screen.findByLabelText('New day starts at (hour 0–23)', {}, { timeout: 5000 })).toBeInTheDocument();
    for (const gone of ['Dine-in orders', 'Takeaway orders', 'Delivery orders', 'POS starts with', 'Most of one item in an order', 'Dish name size on the POS', 'Highest price of one open item (₹)'])
      expect(screen.queryByLabelText(gone)).not.toBeInTheDocument();
    expect(screen.queryByText(/kitchen screen|dish|takeaway/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ takeawayEnabled: true, defaultOrderType: 'Takeaway', maxItemQuantity: 99, openItemMaxPrice: 2000 });
  });

  it('Settings of a restaurant stay complete', async () => {
    open('/admin/settings', FOOD);
    expect(await screen.findByLabelText('Dine-in orders', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Most of one item in an order')).toBeInTheDocument();
  });

  it('Billing settings: only what the grocery bill uses', async () => {
    open('/admin/billing', GROCERY);
    expect(await screen.findByLabelText('Bill language', {}, { timeout: 5000 })).toBeInTheDocument();
    for (const word of [/KOT/, /dish/i, /Menu prices/]) expect(screen.queryByText(word)).not.toBeInTheDocument();
  });

  it('Setup asks for products, not for a menu', async () => {
    open('/admin/setup', GROCERY);
    const step = await screen.findByRole('listitem', { name: 'Products' }, { timeout: 5000 });
    expect(within(step).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/retail/products');
    expect(screen.queryByText(/KOT|kitchen|menu/i, { ignore: '.pos-menu-button' })).not.toBeInTheDocument();
  });

  it('Staff: no captain and no kitchen role', async () => {
    open('/admin/staff', GROCERY);
    fireEvent.click(await screen.findByRole('button', { name: 'Add staff' }, { timeout: 5000 }));
    const role = await screen.findByLabelText('Role');
    const roles = within(role).getAllByRole('option').map((o) => o.value);
    expect(roles).toEqual(expect.arrayContaining(['admin', 'manager', 'cashier']));
    for (const food of ['waiter', 'kitchen', 'kitchen-device']) expect(roles).not.toContain(food);
    expect(screen.queryByText('Kitchen screen device')).not.toBeInTheDocument();
  });
});
