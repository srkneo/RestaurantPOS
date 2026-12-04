// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const MIXED_MENU = [
  { id: 1, name: 'Regular Dal', price: 120, category: 'Mains', isVeg: true, isFavorite: false },
  { id: 2, name: 'Plain Rice', price: 80, category: 'Sides', isVeg: true, isFavorite: false },
  { id: 3, name: 'Star Lassi', price: 60, category: 'Drinks', isVeg: true, isFavorite: true },
  { id: 4, name: 'Alpha Paneer', price: 240, category: 'Mains', isVeg: true, isFavorite: true },
];

function stubPosApi(menu = MIXED_MENU) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/menuitems') return { ok: true, json: async () => menu };
    if (url === '/api/tables') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return { ok: true, json: async () => ({ defaultOrderType: 'Takeaway', simpleCounter: true }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

function renderPos() {
  return render(<MemoryRouter><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('POS menu favourites (FAV1)', () => {
  it('puts favourites first in All, shows Favourites chip, star badge on cards and keeps favourites first in search', async () => {
    stubPosApi();
    const { container } = renderPos();
    expect(await screen.findByRole('button', { name: 'Add Star Lassi' }, { timeout: 5000 })).toBeInTheDocument();

    const chip = screen.getByRole('button', { name: '★ Favourites' });
    expect(chip).toBeInTheDocument();

    const namesInAll = Array.from(container.querySelectorAll('.pos-item .pos-item-name')).map((el) => el.textContent);
    expect(namesInAll).toEqual(['Star Lassi', 'Alpha Paneer', 'Regular Dal', 'Plain Rice']);

    // Star badge is shown on favourite cards only.
    expect(container.querySelectorAll('.pos-item .pos-fav-star')).toHaveLength(2);

    // Clicking Favourites chip filters to favourites only.
    fireEvent.click(chip);
    const favOnly = Array.from(container.querySelectorAll('.pos-item .pos-item-name')).map((el) => el.textContent);
    expect(favOnly).toEqual(['Star Lassi', 'Alpha Paneer']);

    // Searching keeps favourites first.
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByLabelText('Search menu'), { target: { value: 'a' } });
    const searchNames = Array.from(container.querySelectorAll('.pos-item .pos-item-name')).map((el) => el.textContent);
    expect(searchNames).toEqual(['Star Lassi', 'Alpha Paneer', 'Regular Dal', 'Plain Rice']);
  });

  it('hides Favourites chip when no dish is a favourite', async () => {
    stubPosApi(MIXED_MENU.map((m) => ({ ...m, isFavorite: false })));
    renderPos();
    await screen.findByRole('button', { name: 'Add Regular Dal' }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: '★ Favourites' })).not.toBeInTheDocument();
  });

  it('keeps favourites first from offline menuCache when the server is unreachable', async () => {
    stubPosApi();
    renderPos();
    expect(await screen.findByRole('button', { name: 'Add Star Lassi' }, { timeout: 5000 })).toBeInTheDocument();
    const saved = JSON.parse(localStorage.getItem('pos-menu:anon'));
    expect(saved.menu.find((m) => m.id === 3).isFavorite).toBe(true);

    cleanup();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const { container } = renderPos();
    expect(await screen.findByRole('button', { name: 'Add Star Lassi' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '★ Favourites' })).toBeInTheDocument();
    const names = Array.from(container.querySelectorAll('.pos-item .pos-item-name')).map((el) => el.textContent);
    expect(names).toEqual(['Star Lassi', 'Alpha Paneer', 'Regular Dal', 'Plain Rice']);
  });
});
