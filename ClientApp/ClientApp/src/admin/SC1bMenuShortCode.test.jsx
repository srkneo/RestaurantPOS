// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import MenuPage from './MenuPage';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: { roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

// SC1b: Short code field and numbering button on the Menu page.
const CATEGORIES = [{ id: 1, name: 'Dosa', sortOrder: 1, isActive: true }];
const ITEMS = [
  { id: 10, name: 'Masala Dosa', price: 100, categoryId: 1, category: 'Dosa', description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 1, stationId: null, sellUnit: 'piece', shortCode: '12' },
  { id: 11, name: 'Plain Dosa', price: 80, categoryId: 1, category: 'Dosa', description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 2, stationId: null, sellUnit: 'piece', shortCode: null },
];

function mockApi(writeResponse = { ok: true, status: 200, json: async () => ({}) }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return writeResponse;
    if (url.endsWith('/categories')) return { ok: true, json: async () => CATEGORIES };
    if (url.endsWith('/stations')) return { ok: true, json: async () => [] };
    return { ok: true, json: async () => ITEMS };
  }));
  return calls;
}

function renderPage() {
  render(<MemoryRouter><I18nProvider><ToastProvider><MenuPage /></ToastProvider></I18nProvider></MemoryRouter>);
}

async function openMasala() {
  const row = (await screen.findAllByRole('row', {}, { timeout: 5000 })).find((r) => r.textContent.includes('Masala Dosa'));
  fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
  return screen.getByRole('dialog');
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { roles: ['admin'] } };
});

describe('Menu page short codes (SC1b)', () => {
  it('shows the code in the list and in the form, and saves a changed code', async () => {
    const calls = mockApi();
    renderPage();
    const dialog = await openMasala();
    const field = within(dialog).getByLabelText('Short code');
    expect(field).toHaveValue('12');
    fireEvent.change(field, { target: { value: 'cpd' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(put.url).toBe('/api/admin/menu/items/10');
    expect(JSON.parse(put.options.body).shortCode).toBe('cpd');
  });

  it('sends an empty code to remove it', async () => {
    const calls = mockApi();
    renderPage();
    const dialog = await openMasala();
    fireEvent.change(within(dialog).getByLabelText('Short code'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(JSON.parse(calls.find((c) => c.options?.method === 'PUT').options.body).shortCode).toBe('');
  });

  it('shows the server message for a code that is already used', async () => {
    mockApi({ ok: false, status: 400, json: async () => ({ errors: { shortcode: ['Short code CPD is already used by Cheese Paneer Dosa.'] } }) });
    renderPage();
    const dialog = await openMasala();
    fireEvent.change(within(dialog).getByLabelText('Short code'), { target: { value: 'CPD' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Short code CPD is already used by Cheese Paneer Dosa.')).toBeInTheDocument();
  });

  it('numbers the items without a code', async () => {
    const calls = mockApi({ ok: true, status: 200, json: async () => ({ numbered: 1 }) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Give numbers to items without a code' }, { timeout: 5000 }));
    expect(await screen.findByText('Items numbered: 1.')).toBeInTheDocument();
    const post = calls.find((c) => c.options?.method === 'POST');
    expect(post.url).toBe('/api/admin/menu/items/short-codes/number');
  });

  it('shows an error when numbering fails', async () => {
    mockApi({ ok: false, status: 403, json: async () => ({}) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Give numbers to items without a code' }, { timeout: 5000 }));
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
  });

  it.each(['cashier', 'waiter'])('has no numbering button for %s', async (role) => {
    auth.value = { user: { roles: [role] } };
    mockApi();
    renderPage();
    await screen.findAllByRole('row', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'Give numbers to items without a code' })).not.toBeInTheDocument();
  });
});
