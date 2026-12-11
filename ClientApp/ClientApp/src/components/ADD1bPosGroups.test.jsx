// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// ADD1b: a dish with add-on groups opens the dialog on the POS and sends its choiceIds; other choices make another line.
const PIZZA = {
  id: 5, name: 'Pizza', price: 250, category: 'Mains', isVeg: true,
  variants: [{ id: 51, name: 'Regular', price: 250, isAvailable: true }, { id: 52, name: 'Large', price: 350, isAvailable: true }],
  addOns: [],
  groups: [
    { id: 1, name: 'Crust', minChoices: 1, maxChoices: 1, isAvailable: true, choices: [{ id: 11, name: 'Thin', price: 0, isAvailable: true, sizePrices: [] }] },
    {
      id: 2, name: 'Toppings', minChoices: 0, maxChoices: 3, isAvailable: true,
      choices: [
        { id: 21, name: 'Olives', price: 20, isAvailable: true, sizePrices: [{ size: 'Large', price: 40 }] },
        { id: 22, name: 'Corn', price: 20, isAvailable: true, sizePrices: [{ size: 'Large', price: 30 }] },
      ],
    },
  ],
};
const TEA = { id: 7, name: 'Tea', price: 20, category: 'Drinks', isVeg: true, variants: [], addOns: [] };

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/menuitems') return { ok: true, json: async () => [PIZZA, TEA] };
    if (url === '/api/tables') return { ok: true, json: async () => [{ id: 1, tableNumber: '1' }] };
    if (url === '/api/orders') return { ok: true, status: 200, json: async () => ({ message: 'Order placed', orderId: 1, tokenNumber: 7 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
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

describe('ADD1b add-on groups on the POS', () => {
  it('sends the choice ids of each line and keeps other toppings as another line', async () => {
    const calls = mockApi();
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Add Pizza' }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: /^Large/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Thin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Olives + ₹40.00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add · ₹390.00' }));
    expect(screen.getByText('Crust: Thin, Toppings: Olives')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add Pizza' }));
    fireEvent.click(screen.getByRole('button', { name: /^Large/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Thin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Corn + ₹30.00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add · ₹380.00' }));
    expect(screen.getByText('Total, 2 items')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Table'));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tables' })).getByRole('button', { name: 'Table 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Order placed. Token 7')).toBeInTheDocument();
    const body = JSON.parse(calls.filter((c) => c.options?.method === 'POST').at(-1).options.body);
    expect(body.items).toEqual([
      { menuItemId: 5, quantity: 1, note: null, variantId: 52, choiceIds: [11, 21] },
      { menuItemId: 5, quantity: 1, note: null, variantId: 52, choiceIds: [11, 22] },
    ]);
  });
});
