// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import BillingSettingsPage from './BillingSettingsPage';
import MenuPage from './MenuPage';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// GST1a3b: Specified premises switch in Billing settings (Regular GST only), new dishes at 18% there,
// the Outside GST tick on the dish form and its tag in the owner menu list.
const SETTINGS = {
  taxMode: 'None', pricesIncludeTax: false, billPrefix: 'INV', upiId: null, upiName: null, paperWidth: 80, printLanguage: 'en',
  smallChangeLimit: null, specifiedPremises: false,
};
const PREMISES = 'Specified premises (hotel room tariff above Rs 7,500 a day)';
const OUTSIDE = 'Outside GST (alcohol, state VAT)';

function mockBilling(settings = SETTINGS, put) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method === 'PUT') return put ?? { ok: true, status: 200, json: async () => JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => settings };
  }));
  return calls;
}

const renderBilling = () => render(<I18nProvider><ToastProvider><BillingSettingsPage /></ToastProvider></I18nProvider>);

const CATEGORIES = [{ id: 1, name: 'Bar', sortOrder: 1, isActive: true }];
const ITEMS = [
  { id: 20, name: 'Kingfisher', price: 250, categoryId: 1, category: 'Bar', description: null, isVeg: true, isAvailable: true, taxRate: 0, sortOrder: 1, stationId: null, sellUnit: 'piece', shortCode: null, outsideGst: true },
  { id: 21, name: 'Masala Peanuts', price: 90, categoryId: 1, category: 'Bar', description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 2, stationId: null, sellUnit: 'piece', shortCode: null, outsideGst: false },
];

function mockMenu({ billing = { ok: true, status: 200, json: async () => SETTINGS }, write = { ok: true, status: 200, json: async () => ({}) } } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return write;
    if (url === '/api/admin/billing-settings') return billing;
    if (url.endsWith('/categories')) return { ok: true, status: 200, json: async () => CATEGORIES };
    if (url.endsWith('/stations')) return { ok: true, status: 200, json: async () => [] };
    if (url.startsWith('/api/admin/menu/photo-search')) return { ok: false, status: 409, json: async () => ({ code: 'photos-not-set-up' }) };
    return { ok: true, status: 200, json: async () => ITEMS };
  }));
  return calls;
}

const renderMenu = () => render(<MemoryRouter><I18nProvider><ToastProvider><MenuPage /></ToastProvider></I18nProvider></MemoryRouter>);

async function rowOf(name) {
  return (await screen.findAllByRole('row', {}, { timeout: 5000 })).find((r) => r.textContent.includes(name));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GST1a3b Specified premises in Billing settings', () => {
  it('shows the switch only with Regular GST and saves it switched on', async () => {
    const calls = mockBilling();
    renderBilling();
    const tax = await screen.findByLabelText('GST', {}, { timeout: 5000 });
    expect(screen.queryByLabelText(PREMISES)).not.toBeInTheDocument();
    fireEvent.change(tax, { target: { value: 'Regular' } });
    fireEvent.click(screen.getByLabelText(PREMISES));
    expect(screen.getByText('GST bills show GST 18% and new dishes start at 18% GST.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Change GST' }));

    expect(await screen.findByText('Billing settings saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(JSON.parse(put.options.body)).toMatchObject({ taxMode: 'Regular', specifiedPremises: true });
  });

  it('hides the switch and sends it off when the GST mode leaves Regular', async () => {
    const calls = mockBilling({ ...SETTINGS, taxMode: 'Regular', specifiedPremises: true });
    renderBilling();
    const box = await screen.findByLabelText(PREMISES, {}, { timeout: 5000 });
    expect(box).toBeChecked();
    fireEvent.change(screen.getByLabelText('GST'), { target: { value: 'Composition' } });
    expect(screen.queryByLabelText(PREMISES)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Change GST' }));

    expect(await screen.findByText('Billing settings saved.')).toBeInTheDocument();
    const body = JSON.parse(calls.find((c) => c.options?.method === 'PUT').options.body);
    expect(body).toMatchObject({ taxMode: 'Composition', specifiedPremises: false });
  });

  it('shows the server message under the switch (negative)', async () => {
    mockBilling({ ...SETTINGS, taxMode: 'Regular', specifiedPremises: true }, {
      ok: false, status: 400, json: async () => ({ errors: { SpecifiedPremises: ['Specified premises needs the tax mode Regular.'] } }),
    });
    renderBilling();
    await screen.findByLabelText(PREMISES, {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Specified premises needs the tax mode Regular.')).toBeInTheDocument();
  });
});

describe('GST1a3b Outside GST on the Menu page', () => {
  it('tags dishes outside GST in the menu list only', async () => {
    mockMenu();
    renderMenu();
    const beer = await rowOf('Kingfisher');
    expect(within(beer).getByText('Outside GST')).toBeInTheDocument();
    const peanuts = await rowOf('Masala Peanuts');
    expect(within(peanuts).queryByText('Outside GST')).not.toBeInTheDocument();
  });

  it('sends outsideGst true for a new dish ticked Outside GST', async () => {
    const calls = mockMenu({ write: { ok: true, status: 201, json: async () => ({}) } });
    renderMenu();
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Old Monk' } });
    fireEvent.change(within(dialog).getByLabelText('Price (₹)'), { target: { value: '300' } });
    fireEvent.click(within(dialog).getByLabelText(OUTSIDE));
    expect(within(dialog).getByText('Billed on its own bill without GST. At a GST outlet it cannot share a bill with other dishes.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    const post = calls.find((c) => c.options?.method === 'POST');
    expect(JSON.parse(post.options.body)).toMatchObject({ name: 'Old Monk', price: 300, taxRate: 5, outsideGst: true });
  });

  it('sends outsideGst false when the tick is taken off a dish outside GST', async () => {
    const calls = mockMenu();
    renderMenu();
    fireEvent.click(within(await rowOf('Kingfisher')).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    const box = within(dialog).getByLabelText(OUTSIDE);
    expect(box).toBeChecked();
    fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(put.url).toBe('/api/admin/menu/items/20');
    expect(JSON.parse(put.options.body).outsideGst).toBe(false);
  });

  it('starts a new dish at 18% GST at specified premises', async () => {
    mockMenu({ billing: { ok: true, status: 200, json: async () => ({ ...SETTINGS, taxMode: 'Regular', specifiedPremises: true }) } });
    renderMenu();
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('GST rate (%)')).toHaveValue('18'));
  });

  it('keeps 5% when the billing settings cannot be read (negative)', async () => {
    const calls = mockMenu({ billing: { ok: false, status: 403, json: async () => ({}) } });
    renderMenu();
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }, { timeout: 5000 }));
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/billing-settings')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(within(dialog).getByLabelText('GST rate (%)')).toHaveValue('5');
  });
});
