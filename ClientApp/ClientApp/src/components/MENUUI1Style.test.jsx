// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const css = readFileSync(resolve(__dirname, './POSMenu.css'), 'utf8');

const MIXED_DISHES = [
  { id: 1, name: 'Gujarati Thali', price: 200, category: 'Thali', categoryId: 10, isVeg: true, photoVersion: 12 },
  { id: 2, name: 'Punjabi Thali', price: 240, category: 'Thali', categoryId: 10, isVeg: true, photoVersion: null },
];
const NO_PHOTO_DISHES = [
  { id: 1, name: 'Gujarati Thali', price: 200, category: 'Thali', categoryId: 10, isVeg: true, photoVersion: null },
  { id: 2, name: 'Punjabi Thali', price: 240, category: 'Thali', categoryId: 10, isVeg: true, photoVersion: null },
];
const LUNCH = { id: 5, name: 'Lunch', categoryIds: [10] };
const BAR = { id: 6, name: 'Bar', categoryIds: [11] };

function stubApi({ items = MIXED_DISHES, menus = { menus: [], defaultMenuId: null }, showPosPhotos = true } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/menuitems') return { ok: true, json: async () => items };
    if (url === '/api/tables') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return { ok: true, json: async () => ({ defaultOrderType: 'Takeaway', simpleCounter: true, showPosPhotos }) };
    if (url === '/api/menus') return { ok: true, json: async () => menus };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderPos = () => render(<MemoryRouter><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('MENUUI1 POS menu styling', () => {
  it('renders pill buttons instead of a native select dropdown for multiple menus', async () => {
    stubApi({ menus: { menus: [LUNCH, BAR], defaultMenuId: 5 } });
    const { container } = renderPos();
    const menuBar = await screen.findByRole('group', { name: 'Menu' }, { timeout: 5000 });
    expect(container.querySelector('select#pos-menu-card')).toBeNull();
    expect(within(menuBar).getByRole('button', { name: 'Lunch' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(menuBar).getByRole('button', { name: 'Bar' }));
    await waitFor(() => expect(within(menuBar).getByRole('button', { name: 'Bar' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('adds a placeholder header on no-photo cards when other dishes in the view have photos', async () => {
    stubApi({ items: MIXED_DISHES, showPosPhotos: true });
    renderPos();
    const gujarati = await screen.findByRole('button', { name: 'Add Gujarati Thali' }, { timeout: 5000 });
    const punjabi = screen.getByRole('button', { name: 'Add Punjabi Thali' });
    expect(gujarati.querySelector('img.pos-item-photo')).not.toBeNull();
    expect(gujarati.querySelector('.pos-item-photo-empty')).toBeNull();
    expect(punjabi.querySelector('img.pos-item-photo')).toBeNull();
    expect(punjabi.querySelector('.pos-item-photo-empty')).not.toBeNull();
  });

  it('omits the placeholder header when no dishes have photos or photos are turned off (negative)', async () => {
    stubApi({ items: NO_PHOTO_DISHES, showPosPhotos: true });
    renderPos();
    await screen.findByRole('button', { name: 'Add Punjabi Thali' }, { timeout: 5000 });
    expect(document.querySelectorAll('.pos-item-photo-empty')).toHaveLength(0);
    cleanup();

    stubApi({ items: MIXED_DISHES, showPosPhotos: false });
    renderPos();
    await screen.findByRole('button', { name: 'Add Punjabi Thali' }, { timeout: 5000 });
    expect(document.querySelectorAll('.pos-item-photo')).toHaveLength(0);
  });

  it('keeps the green POS theme variables and prevents menu bar shrinking in the scrolling column', () => {
    expect(css).toMatch(/\.pos-menu-bar \{[^}]*flex-shrink:\s*0/);
    expect(css).toMatch(/\.pos-menu-pill\[aria-pressed="true"\] \{[^}]*background:\s*var\(--pos-accent\)/);
    expect(css).toMatch(/\.pos-item-photo-empty \{[^}]*display:\s*flex/);
  });
});
