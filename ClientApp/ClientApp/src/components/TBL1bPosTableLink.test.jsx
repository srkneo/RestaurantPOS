// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

// TBL1b (Mahesh, 13 Dec 2026): the table view opens /pos?table=<id> with that table chosen, and /pos?type=Takeaway for Pick up.
vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: true, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};
const TABLES = [
  { id: 1, tableNumber: '1', status: 'Free' },
  { id: 2, tableNumber: 'T2', status: 'Occupied', orderId: 9, tokenNumber: 3, orderVersion: 1, since: new Date().toISOString(), amount: 40 },
];

function mockApi(settings = SETTINGS) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/menuitems') return { ok: true, status: 200, json: async () => [{ id: 3, name: 'Fries', price: 3, category: 'Sides', isVeg: true }] };
    if (url === '/api/tables') return { ok: true, status: 200, json: async () => TABLES };
    if (url === '/api/store/settings') return { ok: true, status: 200, json: async () => settings };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}><I18nProvider initialLang="en"><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('POS opened from the table view', () => {
  it('chooses the table and dine-in, even when the business starts with takeaway', async () => {
    mockApi();
    renderAt('/pos?table=2');
    expect(await screen.findByText('Table T2 has token 3 open. New items are added to it.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dine-in' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a table that is not in the list chooses nothing and says so (negative)', async () => {
    mockApi({ ...SETTINGS, defaultOrderType: 'DineIn' });
    renderAt('/pos?table=99');
    expect(await screen.findByText('That table is not in the list any more. Choose a table.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Table', { exact: true })).toHaveTextContent('Choose table');
  });

  it('Pick up opens takeaway', async () => {
    mockApi({ ...SETTINGS, defaultOrderType: 'DineIn' });
    renderAt('/pos?type=Takeaway');
    expect(await screen.findByLabelText('Customer name', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Takeaway' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Pick up stays on dine-in when the business has no takeaway (negative)', async () => {
    mockApi({ ...SETTINGS, defaultOrderType: 'DineIn', takeawayEnabled: false });
    renderAt('/pos?type=Takeaway');
    expect(await screen.findByLabelText('Table', { exact: true }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Customer name')).not.toBeInTheDocument();
  });
});
