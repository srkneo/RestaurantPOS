// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PlatformPage from './PlatformPage';

// C9b: the platform changes the outlet type or single features of a business later.
const TENANTS = [
  { id: 7, name: 'Shah Dairy', isActive: true, createdAt: '2026-11-14T00:00:00Z', outletCount: 1, staffCount: 2, lastOrderAt: '2026-11-14T10:30:00Z',
    outletType: 'dairy', capabilities: ['stock'] },
  { id: 8, name: 'Anand Thali House', isActive: true, createdAt: '2026-11-14T00:00:00Z', outletCount: 1, staffCount: 4, lastOrderAt: '2026-11-14T10:30:00Z',
    outletType: 'custom', capabilities: ['tables', 'reservations', 'qr-ordering', 'stock', 'recipes'] },
];

const TYPES = {
  types: [
    { key: 'restaurant', name: 'Restaurant', description: 'Dine-in.', capabilities: ['tables', 'reservations', 'qr-ordering', 'stock', 'recipes'] },
    { key: 'dairy', name: 'Dairy', description: 'Milk by litre.', capabilities: ['stock'] },
  ],
  capabilities: [
    { key: 'tables', name: 'Tables', description: 'Dine-in tables.', dependsOn: [] },
    { key: 'reservations', name: 'Reservations', description: 'Bookings.', dependsOn: ['tables'] },
    { key: 'qr-ordering', name: 'QR ordering', description: 'Guests order by QR.', dependsOn: ['tables'] },
    { key: 'stock', name: 'Stock', description: 'Stock items.', dependsOn: [] },
    { key: 'recipes', name: 'Recipes', description: 'Recipes use stock.', dependsOn: ['stock'] },
  ],
};

const CUSTOM_NOTE = 'Custom: these features differ from the outlet type.';

function mockApi(write = { ok: true, status: 200, json: async () => ({}) }, types = TYPES) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return write;
    if (url === '/api/platform/outlet-types') {
      return types ? { ok: true, json: async () => types } : { ok: false, status: 500, json: async () => ({}) };
    }
    return { ok: true, json: async () => TENANTS };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><PlatformPage /></ToastProvider></I18nProvider>);

// Opens Features of one business and waits for the outlet types.
async function openFeatures(name, waitForTypes = true) {
  const row = (await screen.findByText(name)).closest('tr');
  fireEvent.click(within(row).getByRole('button', { name: 'Features' }));
  const dialog = screen.getByRole('dialog');
  if (waitForTypes) await within(dialog).findByRole('option', { name: 'Dairy' });
  return dialog;
}

const putCall = (calls) => calls.find((c) => c.options?.method === 'PUT');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Platform page: change features later', () => {
  it('opens with the business type and its features ticked', async () => {
    mockApi();
    renderPage();
    const dialog = await openFeatures('Shah Dairy');
    expect(within(dialog).getByRole('heading', { name: 'Features of Shah Dairy' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Outlet type')).toHaveValue('dairy');
    expect(within(dialog).getByLabelText('Stock')).toBeChecked();
    expect(within(dialog).getByLabelText('Tables')).not.toBeChecked();
    expect(within(dialog).queryByText(CUSTOM_NOTE)).not.toBeInTheDocument();
  });

  it('shows an older business as custom with the features it uses', async () => {
    mockApi();
    renderPage();
    const dialog = await openFeatures('Anand Thali House');
    expect(within(dialog).getByLabelText('Outlet type')).toHaveValue('custom');
    expect(within(dialog).getByRole('option', { name: 'Custom (own feature list)' })).toBeInTheDocument();
    ['Tables', 'Reservations', 'QR ordering', 'Stock', 'Recipes'].forEach((label) => expect(within(dialog).getByLabelText(label)).toBeChecked());
    expect(within(dialog).getByText(CUSTOM_NOTE)).toBeInTheDocument();
  });

  it('choosing another type ticks its features and saves them', async () => {
    const calls = mockApi();
    renderPage();
    const dialog = await openFeatures('Shah Dairy');
    fireEvent.change(within(dialog).getByLabelText('Outlet type'), { target: { value: 'restaurant' } });
    expect(within(dialog).getByLabelText('Tables')).toBeChecked();
    expect(within(dialog).getByLabelText('Recipes')).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save features' }));

    expect(await screen.findByText('Features of Shah Dairy saved.')).toBeInTheDocument();
    const put = putCall(calls);
    expect(put.url).toBe('/api/platform/tenants/7/features');
    expect(JSON.parse(put.options.body)).toEqual({ outletType: 'restaurant', capabilities: ['tables', 'reservations', 'qr-ordering', 'stock', 'recipes'] });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.filter((c) => c.url === '/api/platform/tenants' && !c.options?.method).length).toBeGreaterThanOrEqual(2);
  });

  it('ticking a feature also ticks what it needs, shows custom and saves in registry order', async () => {
    const calls = mockApi();
    renderPage();
    const dialog = await openFeatures('Shah Dairy');
    fireEvent.click(within(dialog).getByLabelText('QR ordering'));
    expect(within(dialog).getByLabelText('Tables')).toBeChecked();
    expect(within(dialog).getByText(CUSTOM_NOTE)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save features' }));
    expect(await screen.findByText('Features of Shah Dairy saved.')).toBeInTheDocument();
    expect(JSON.parse(putCall(calls).options.body)).toEqual({ outletType: 'dairy', capabilities: ['tables', 'qr-ordering', 'stock'] });
  });

  it('unticking a feature also unticks the features that need it', async () => {
    const calls = mockApi();
    renderPage();
    const dialog = await openFeatures('Anand Thali House');
    fireEvent.click(within(dialog).getByLabelText('Stock'));
    expect(within(dialog).getByLabelText('Stock')).not.toBeChecked();
    expect(within(dialog).getByLabelText('Recipes')).not.toBeChecked();
    expect(within(dialog).getByLabelText('Tables')).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save features' }));
    expect(await screen.findByText('Features of Anand Thali House saved.')).toBeInTheDocument();
    expect(JSON.parse(putCall(calls).options.body)).toEqual({ outletType: 'custom', capabilities: ['tables', 'reservations', 'qr-ordering'] });
  });

  it('shows the server refusal next to the features and keeps the form open', async () => {
    mockApi({ ok: false, status: 400, json: async () => ({ errors: { capabilities: ['Capability qr-ordering is not in the trial plan.'] } }) });
    renderPage();
    const dialog = await openFeatures('Shah Dairy');
    fireEvent.click(within(dialog).getByLabelText('QR ordering'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save features' }));
    expect(await within(dialog).findByText('Capability qr-ordering is not in the trial plan.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('Features of Shah Dairy saved.')).not.toBeInTheDocument();
  });

  it('shows the error when the outlet types do not load', async () => {
    mockApi(undefined, null);
    renderPage();
    const dialog = await openFeatures('Shah Dairy', false);
    expect(await within(dialog).findByText('Could not load the outlet types. Close the form and try again.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Outlet type')).toBeDisabled();
    expect(within(dialog).queryByLabelText('Stock')).not.toBeInTheDocument();
  });

  it('cancel sends nothing', async () => {
    const calls = mockApi();
    renderPage();
    const dialog = await openFeatures('Shah Dairy');
    fireEvent.click(within(dialog).getByLabelText('Tables'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(putCall(calls)).toBeUndefined();
  });
});
