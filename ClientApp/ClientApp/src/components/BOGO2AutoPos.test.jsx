// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';
import { bogoCartOffers } from './buyOneGetOne';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const PIZZA = {
  id: 1, name: 'Margherita Pizza', price: 200, category: 'Pizza', isVeg: true, buyOneGetOne: true,
  variants: [{ id: 10, name: 'Regular', price: 200 }, { id: 11, name: 'Large', price: 300 }],
  addOns: [],
};
const PLAIN_PIZZA = { id: 2, name: 'Farmhouse Pizza', price: 200, category: 'Pizza', isVeg: true, buyOneGetOne: true, variants: [], addOns: [] };
const COKE = { id: 3, name: 'Coke', price: 50, category: 'Drinks', isVeg: true, buyOneGetOne: false, variants: [], addOns: [] };

const MENU = [PIZZA, PLAIN_PIZZA, COKE];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BOGO2 automatic Buy 1 Get 1 helper', () => {
  it('computes half rounded down per dish and size, keeping add-ons charged', () => {
    expect(bogoCartOffers([{ key: 'a', id: 2, price: 200, quantity: 1 }], MENU).totalDiscount).toBe(0);
    expect(bogoCartOffers([{ key: 'a', id: 2, price: 200, quantity: 2 }], MENU).totalDiscount).toBe(200);
    expect(bogoCartOffers([{ key: 'a', id: 2, price: 200, quantity: 3 }], MENU).totalDiscount).toBe(200);
    expect(bogoCartOffers([{ key: 'a', id: 2, price: 200, quantity: 4 }], MENU).totalDiscount).toBe(400);

    // Two Regular pizzas with ₹30 extra cheese: only the ₹200 base price is free.
    const withCheese = bogoCartOffers([{ key: 'c', id: 1, variantId: 10, price: 230, quantity: 2 }], MENU);
    expect(withCheese.totalDiscount).toBe(200);
    expect(withCheese.lineOffers.get('c')).toEqual({ freeCount: 1, amount: 200 });

    // Split across two lines of the same dish & size: first plain line becomes ₹0.
    const split = bogoCartOffers([
      { key: 'p1', id: 1, variantId: 10, price: 200, quantity: 1 },
      { key: 'p2', id: 1, variantId: 10, price: 230, quantity: 1 },
    ], MENU);
    expect(split.totalDiscount).toBe(200);
    expect(split.lineOffers.get('p1')).toEqual({ freeCount: 1, amount: 200 });
    expect(split.lineOffers.get('p2')).toBeUndefined();

    // Different sizes stay separate.
    expect(bogoCartOffers([
      { key: 'r', id: 1, variantId: 10, price: 200, quantity: 1 },
      { key: 'l', id: 1, variantId: 11, price: 300, quantity: 1 },
    ], MENU).totalDiscount).toBe(0);
  });

  it('skips unmarked, open, weighed, complimentary and empty lines', () => {
    expect(bogoCartOffers([
      { key: 'c', id: 3, price: 50, quantity: 4 },
      { key: 'o', id: 2, price: 200, quantity: 2, open: true },
      { key: 'w', id: 2, price: 200, quantity: 2, measure: 0.5 },
      { key: 'x', id: 2, price: 200, quantity: 2, complimentary: true },
    ], MENU).totalDiscount).toBe(0);
  });
});

describe('BOGO2 automatic Buy 1 Get 1 on the POS', () => {
  function mockApi() {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/menuitems') return { ok: true, json: async () => [PLAIN_PIZZA, COKE] };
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

  it('shows the second marked pizza free right in the cart and drops the total automatically', async () => {
    mockApi();
    renderPos();
    const pizzaBtn = await screen.findByRole('button', { name: 'Add Farmhouse Pizza' }, { timeout: 5000 });
    fireEvent.click(pizzaBtn);
    expect(screen.queryByTestId('pos-bogo-line')).not.toBeInTheDocument();
    fireEvent.click(pizzaBtn);
    expect(screen.getByTestId('pos-line-bogo')).toHaveTextContent('1 free (-₹200.00)');
    expect(screen.getByTestId('pos-bogo-line')).toHaveTextContent('Buy 1 Get 1');
    expect(screen.getByTestId('pos-bogo-line')).toHaveTextContent('-₹200.00');
    expect(document.querySelector('.pos-total-amount')).toHaveTextContent('₹200.00');
  });

  it('does not discount an unmarked item', async () => {
    mockApi();
    renderPos();
    const cokeBtn = await screen.findByRole('button', { name: 'Add Coke' }, { timeout: 5000 });
    fireEvent.click(cokeBtn);
    fireEvent.click(cokeBtn);
    expect(screen.queryByTestId('pos-bogo-line')).not.toBeInTheDocument();
    expect(document.querySelector('.pos-total-amount')).toHaveTextContent('₹100.00');
  });
});
