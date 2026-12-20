// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';
import MenusSection from '../admin/MenusSection';
import { itemsOfMenu, pickMenu, MENU_KEY } from './posMenus';

// MENU2b (Mahesh, 13 Dec 2026): several menus; the POS drop-down and the Menus section of the Menu page.
vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const DISHES = [
  { id: 1, name: 'Paneer Tikka', price: 200, category: 'Starters', categoryId: 10, isVeg: true },
  { id: 2, name: 'Dal Fry', price: 150, category: 'Mains', categoryId: 11, isVeg: true },
  { id: 3, name: 'Sweet Lassi', price: 60, category: 'Drinks', categoryId: 12, isVeg: true },
];
const LUNCH = { id: 5, name: 'Lunch', categoryIds: [10, 11] };
const BAR = { id: 6, name: 'Bar', categoryIds: [12, 10] };

function stubPosApi(menus) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/menuitems') return { ok: true, json: async () => DISHES };
    if (url === '/api/tables') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return { ok: true, json: async () => ({ defaultOrderType: 'Takeaway', simpleCounter: true }) };
    if (url === '/api/menus') return { ok: true, json: async () => menus };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderPos = () => render(<MemoryRouter><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);
const shown = (container) => Array.from(container.querySelectorAll('.pos-item .pos-item-name')).map((el) => el.textContent).sort();

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('posMenus helpers', () => {
  it('nothing to choose with 0 or 1 menu (negative)', () => {
    expect(pickMenu([], null, null)).toBeNull();
    expect(pickMenu([LUNCH], 5, 5)).toBeNull();
    expect(pickMenu(undefined, null, null)).toBeNull();
  });

  it('the device choice wins, then the default, then the first menu', () => {
    expect(pickMenu([LUNCH, BAR], 6, 5)).toBe(6);
    expect(pickMenu([LUNCH, BAR], 99, 6)).toBe(6);
    expect(pickMenu([LUNCH, BAR], null, 99)).toBe(5);
  });

  it('a menu shows only its categories; a category can be in two menus', () => {
    expect(itemsOfMenu(DISHES, [LUNCH, BAR], 5).map((i) => i.id)).toEqual([1, 2]);
    expect(itemsOfMenu(DISHES, [LUNCH, BAR], 6).map((i) => i.id)).toEqual([1, 3]);
    expect(itemsOfMenu(DISHES, [LUNCH, BAR], null)).toHaveLength(3);
    expect(itemsOfMenu([{ id: 9, name: 'No category' }], [LUNCH, BAR], 5)).toEqual([]);
  });
});

describe('POS menu drop-down', () => {
  it('is hidden with no menus or one menu (negative)', async () => {
    for (const menus of [{ menus: [], defaultMenuId: null }, { menus: [LUNCH], defaultMenuId: 5 }]) {
      stubPosApi(menus);
      const { container } = renderPos();
      expect(await screen.findByRole('button', { name: 'Add Dal Fry' }, { timeout: 5000 })).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Menu' })).toBeNull();
      expect(shown(container)).toEqual(['Dal Fry', 'Paneer Tikka', 'Sweet Lassi']);
      cleanup();
    }
  });

  it('switching shows only that menu, and the choice is kept on the device', async () => {
    stubPosApi({ menus: [LUNCH, BAR], defaultMenuId: 5 });
    const { container } = renderPos();
    const menuBar = await screen.findByRole('group', { name: 'Menu' }, { timeout: 5000 });
    await waitFor(() => expect(shown(container)).toEqual(['Dal Fry', 'Paneer Tikka']));
    expect(within(menuBar).getByRole('button', { name: 'Lunch' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(menuBar).getByRole('button', { name: 'Bar' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Drinks' })).toBeNull();

    fireEvent.click(within(menuBar).getByRole('button', { name: 'Bar' }));
    await waitFor(() => expect(shown(container)).toEqual(['Paneer Tikka', 'Sweet Lassi']));
    expect(within(menuBar).getByRole('button', { name: 'Bar' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Mains' })).toBeNull();
    expect(localStorage.getItem(MENU_KEY)).toBe('6');
  });

  it('a failed menus call keeps every dish (negative)', async () => {
    stubPosApi(null);
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/menuitems') return { ok: true, json: async () => DISHES };
      if (url === '/api/tables') return { ok: true, json: async () => [] };
      if (url === '/api/store/settings') return { ok: true, json: async () => ({ defaultOrderType: 'Takeaway', simpleCounter: true }) };
      return { ok: false, status: 500, json: async () => ({}) };
    }));
    const { container } = renderPos();
    expect(await screen.findByRole('button', { name: 'Add Sweet Lassi' }, { timeout: 5000 })).toBeInTheDocument();
    expect(shown(container)).toHaveLength(3);
  });
});

describe('Menus section', () => {
  const categories = [{ id: 10, name: 'Starters' }, { id: 11, name: 'Mains' }, { id: 12, name: 'Drinks' }];

  function stubAdmin({ menus = [], post } = {}) {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (url === '/api/admin/menus' && !options) return { ok: true, json: async () => ({ menus, defaultMenuId: null }) };
      if (url === '/api/admin/menus' && options?.method === 'POST') return post ?? { ok: true, json: async () => ({ id: 7, ...JSON.parse(options.body) }) };
      if (url === '/api/admin/menus/default') return { ok: true, json: async () => ({}) };
      if (url.startsWith('/api/admin/menus/') && options?.method === 'DELETE') return { ok: true, status: 204 };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    return calls;
  }

  const renderSection = () => render(<I18nProvider initialLang="en"><ToastProvider><MenusSection categories={categories} /></ToastProvider></I18nProvider>);

  it('adds a menu with ticked categories and makes it the QR menu', async () => {
    const calls = stubAdmin();
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Add menu' }));
    fireEvent.change(screen.getByLabelText('Menu name'), { target: { value: 'Bar' } });
    fireEvent.click(screen.getByLabelText('Drinks'));
    fireEvent.click(screen.getByLabelText('Starters'));
    fireEvent.click(screen.getByLabelText('QR guests see this menu'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/menus/default')).toBe(true));
    const posted = JSON.parse(calls.find((c) => c.options?.method === 'POST').options.body);
    expect(posted).toMatchObject({ name: 'Bar', isActive: true, categoryIds: [12, 10] });
    expect(JSON.parse(calls.find((c) => c.url === '/api/admin/menus/default').options.body)).toEqual({ menuId: 7 });
  });

  it('shows the server message when a name is refused (negative)', async () => {
    stubAdmin({ post: { ok: false, status: 400, json: async () => ({ errors: { name: ['A menu with this name already exists.'] } }) } });
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Add menu' }));
    fireEvent.change(screen.getByLabelText('Menu name'), { target: { value: 'Lunch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A menu with this name already exists.');
  });

  it('marks a turned-off menu and deletes a menu', async () => {
    const calls = stubAdmin({ menus: [{ id: 5, name: 'Lunch', sortOrder: 1, isActive: false, categoryIds: [11] }] });
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Change menu Lunch' }));
    expect(screen.getByRole('button', { name: 'Change menu Lunch' })).toBeInTheDocument();
    expect(screen.getByLabelText('Mains')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Delete menu' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/menus/5' && c.options?.method === 'DELETE')).toBe(true));
  });
});
