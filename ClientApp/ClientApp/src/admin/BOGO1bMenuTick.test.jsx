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

// BOGO1b (Mahesh, 13 Dec 2026): the Buy 1 Get 1 tick on the dish form and its tag in the owner menu list.
const CATEGORIES = [{ id: 1, name: 'Pizza', sortOrder: 1, isActive: true }];
const base = { categoryId: 1, category: 'Pizza', description: null, isVeg: true, isAvailable: true, taxRate: 5, stationId: null, sellUnit: 'piece', shortCode: null, outsideGst: false };
const ITEMS = [
  { ...base, id: 30, name: 'Farmhouse Pizza', price: 200, sortOrder: 1, buyOneGetOne: true },
  { ...base, id: 31, name: 'Garlic Bread', price: 120, sortOrder: 2, buyOneGetOne: false },
];
const TICK = 'Buy 1 Get 1';

function mockMenu(write = { ok: true, status: 200, json: async () => ({}) }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return write;
    if (url === '/api/admin/billing-settings') return { ok: true, status: 200, json: async () => ({ taxMode: 'None' }) };
    if (url.endsWith('/categories')) return { ok: true, status: 200, json: async () => CATEGORIES };
    if (url.endsWith('/stations')) return { ok: true, status: 200, json: async () => [] };
    if (url.startsWith('/api/admin/menu/photo-search')) return { ok: false, status: 409, json: async () => ({ code: 'photos-not-set-up' }) };
    return { ok: true, status: 200, json: async () => ITEMS };
  }));
  return calls;
}

const renderMenu = () => render(<MemoryRouter><I18nProvider><ToastProvider><MenuPage /></ToastProvider></I18nProvider></MemoryRouter>);
const rowOf = async (name) => (await screen.findAllByRole('row', {}, { timeout: 5000 })).find((r) => r.textContent.includes(name));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BOGO1b Buy 1 Get 1 on the Menu page', () => {
  it('tags marked dishes in the menu list only', async () => {
    mockMenu();
    renderMenu();
    expect(within(await rowOf('Farmhouse Pizza')).getByText(TICK)).toBeInTheDocument();
    expect(within(await rowOf('Garlic Bread')).queryByText(TICK)).not.toBeInTheDocument();
  });

  it('sends buyOneGetOne true for a dish ticked on the form', async () => {
    const calls = mockMenu();
    renderMenu();
    fireEvent.click(within(await rowOf('Garlic Bread')).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText(TICK));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(JSON.parse(put.options.body)).toMatchObject({ name: 'Garlic Bread', buyOneGetOne: true });
  });

  it('sends buyOneGetOne false when the tick is taken off, and leaves it out for an unmarked dish (negative)', async () => {
    const calls = mockMenu();
    renderMenu();
    fireEvent.click(within(await rowOf('Farmhouse Pizza')).getByRole('button', { name: 'Edit' }));
    let dialog = screen.getByRole('dialog');
    const box = within(dialog).getByLabelText(TICK);
    expect(box).toBeChecked();
    fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(JSON.parse(calls.filter((c) => c.options?.method === 'PUT')[0].options.body)).toMatchObject({ buyOneGetOne: false });

    fireEvent.click(within(await rowOf('Garlic Bread')).getByRole('button', { name: 'Edit' }));
    dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findAllByText('Saved.');
    const second = JSON.parse(calls.filter((c) => c.options?.method === 'PUT')[1].options.body);
    expect(second).not.toHaveProperty('buyOneGetOne');
  });
});
