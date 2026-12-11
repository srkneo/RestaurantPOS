// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import ItemOptionsDialog from './ItemOptionsDialog';

// ADD1b (Mahesh, 10 Dec): the POS and QR dialog follows the add-on group rules and the prices per size.
const CRUST = {
  id: 1, name: 'Crust', minChoices: 1, maxChoices: 1, isAvailable: true,
  choices: [
    { id: 11, name: 'Thin', price: 0, isAvailable: true, sizePrices: [] },
    { id: 12, name: 'Cheese burst', price: 50, isAvailable: true, sizePrices: [{ size: 'Large', price: 80 }] },
  ],
};
const TOPPINGS = {
  id: 2, name: 'Toppings', minChoices: 0, maxChoices: 3, isAvailable: true,
  choices: [
    { id: 21, name: 'Olives', price: 20, isAvailable: true, sizePrices: [{ size: 'Large', price: 40 }] },
    { id: 22, name: 'Corn', price: 20, isAvailable: true, sizePrices: [{ size: 'large', price: 30 }] },
    { id: 23, name: 'Onion', price: 15, isAvailable: true, sizePrices: [] },
    { id: 24, name: 'Paneer', price: 30, isAvailable: true, sizePrices: [] },
    { id: 25, name: 'Jalapeno', price: 25, isAvailable: false, sizePrices: [] },
  ],
};
const PIZZA = {
  id: 5, name: 'Pizza', price: 250,
  variants: [{ id: 51, name: 'Regular', price: 250, isAvailable: true }, { id: 52, name: 'Large', price: 350, isAvailable: true }],
  addOns: [],
  groups: [CRUST, TOPPINGS],
};

const open = (item = PIZZA) => {
  const onAdd = vi.fn();
  render(<I18nProvider><ItemOptionsDialog item={item} onCancel={vi.fn()} onAdd={onAdd} /></I18nProvider>);
  return onAdd;
};
const group = (name) => within(screen.getByRole('group', { name }));

afterEach(() => cleanup());

describe('ADD1b add-on groups in the POS dialog', () => {
  it('keeps Add off until the Choose 1 group is filled', () => {
    const onAdd = open();
    expect(screen.getByText('Crust: Choose 1.')).toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Add · ₹250.00' });
    expect(add).toBeDisabled();
    fireEvent.click(add);
    expect(onAdd).not.toHaveBeenCalled();

    fireEvent.click(group('Crust').getByRole('button', { name: 'Thin' }));
    expect(screen.queryByText('Crust: Choose 1.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add · ₹250.00' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Add · ₹250.00' }));
    expect(onAdd).toHaveBeenCalledWith({
      id: 5, name: 'Pizza (Regular)', price: 250, variantId: 51, addOnIds: [], choiceIds: [11], options: 'Crust: Thin',
    });
  });

  it('swaps the Choose 1 choice, blocks a 4th topping and a sold-out one', () => {
    open();
    const crust = group('Crust');
    fireEvent.click(crust.getByRole('button', { name: 'Thin' }));
    fireEvent.click(crust.getByRole('button', { name: 'Cheese burst + ₹50.00' }));
    expect(crust.getByRole('button', { name: 'Thin' })).toHaveAttribute('aria-pressed', 'false');
    expect(crust.getByRole('button', { name: 'Cheese burst + ₹50.00' })).toHaveAttribute('aria-pressed', 'true');

    const tops = group('Toppings');
    expect(screen.getByText('· Up to 3')).toBeInTheDocument();
    fireEvent.click(tops.getByRole('button', { name: 'Olives + ₹20.00' }));
    fireEvent.click(tops.getByRole('button', { name: 'Corn + ₹20.00' }));
    fireEvent.click(tops.getByRole('button', { name: 'Onion + ₹15.00' }));
    expect(tops.getByRole('button', { name: 'Paneer + ₹30.00' })).toBeDisabled();
    expect(tops.getByRole('button', { name: /^Jalapeno/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add · ₹355.00' })).toBeEnabled();

    fireEvent.click(tops.getByRole('button', { name: 'Onion + ₹15.00' }));
    expect(tops.getByRole('button', { name: 'Paneer + ₹30.00' })).toBeEnabled();
  });

  it('prices the choices by the chosen size and sends the choice ids', () => {
    const onAdd = open();
    fireEvent.click(screen.getByRole('button', { name: /^Large/ }));
    const tops = group('Toppings');
    expect(tops.getByRole('button', { name: 'Olives + ₹40.00' })).toBeInTheDocument();
    expect(tops.getByRole('button', { name: 'Corn + ₹30.00' })).toBeInTheDocument();
    expect(tops.getByRole('button', { name: 'Onion + ₹15.00' })).toBeInTheDocument();
    fireEvent.click(group('Crust').getByRole('button', { name: 'Cheese burst + ₹80.00' }));
    fireEvent.click(tops.getByRole('button', { name: 'Corn + ₹30.00' }));
    fireEvent.click(tops.getByRole('button', { name: 'Olives + ₹40.00' }));

    fireEvent.click(screen.getByRole('button', { name: /^Regular/ }));
    expect(screen.getByRole('button', { name: 'Add · ₹340.00' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /^Large/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add · ₹500.00' }));
    expect(onAdd).toHaveBeenCalledWith({
      id: 5, name: 'Pizza (Large)', price: 500, variantId: 52, addOnIds: [], choiceIds: [12, 21, 22],
      options: 'Crust: Cheese burst, Toppings: Olives & Corn',
    });
  });

  it('an item without groups works as before', () => {
    const onAdd = open({ id: 7, name: 'Burger', price: 100, variants: [], addOns: [{ id: 71, name: 'Cheese', price: 20, isAvailable: true }] });
    expect(screen.queryByRole('group', { name: 'Crust' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cheese + ₹20.00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add · ₹120.00' }));
    expect(onAdd).toHaveBeenCalledWith({
      id: 7, name: 'Burger', price: 120, variantId: null, addOnIds: [71], choiceIds: [], options: 'Cheese',
    });
  });
});
