// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// ICON1a (Mahesh, 19 Dec 2026): a tile in the order shows a cart icon; "N in cart" is only the hover tooltip and screen-reader text.
const TEA = { id: 7, name: 'Tea', price: 20, category: 'Drinks', isVeg: true, variants: [], addOns: [] };
const COFFEE = { id: 8, name: 'Coffee', price: 40, category: 'Drinks', isVeg: true, variants: [], addOns: [] };

function mockApi() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/menuitems') return { ok: true, json: async () => [TEA, COFFEE] };
    if (url === '/api/tables') return { ok: true, json: async () => [{ id: 1, tableNumber: '1' }] };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderPos = () => render(
  <MemoryRouter initialEntries={['/pos']}>
    <I18nProvider>
      <ToastProvider>
        <Routes><Route path="/pos" element={<POSMenu />} /></Routes>
      </ToastProvider>
    </I18nProvider>
  </MemoryRouter>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ICON1a cart icon on the POS tile', () => {
  it('shows a cart icon with the count in the tooltip, not the words on the tile', async () => {
    mockApi();
    renderPos();
    const tea = await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 });
    fireEvent.click(tea);
    fireEvent.click(tea);
    const badge = tea.querySelector('[data-testid="pos-in-cart"]');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('title', '2 in cart');
    expect(badge.querySelector('svg')).not.toBeNull();
    expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('2 in cart')).toHaveClass('visually-hidden');
  });

  it('shows no cart icon on a tile that is not in the order', async () => {
    mockApi();
    renderPos();
    const tea = await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 });
    fireEvent.click(tea);
    const coffee = screen.getByRole('button', { name: 'Add Coffee' });
    expect(coffee.querySelector('[data-testid="pos-in-cart"]')).toBeNull();
    expect(screen.queryByTitle(/in cart/)).toHaveAttribute('title', '1 in cart');
    expect(screen.queryAllByTitle(/in cart/)).toHaveLength(1);
  });
});
