// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import OpenItemDialog from './OpenItemDialog';
import {
  DEFAULT_OPEN_MAX, canAddOpenItem, needsOpenPin, openMax, checkOpenItem, openCartLine, openOrderLine, hasOpenLines,
} from './openItemsPos';
import { resumeLines } from './heldOrders';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

// OPEN1b (Mahesh, 13 Dec 2026): open item button and dialog on the POS.
afterEach(cleanup);

const show = (props) => render(
  <I18nProvider>
    <OpenItemDialog open maxPrice={2000} onAdd={vi.fn()} onPin={vi.fn()} onClose={vi.fn()} {...props} />
  </I18nProvider>,
);
const fill = (name, price, qty) => {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: price } });
  if (qty != null) fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: qty } });
};

describe('open item rules', () => {
  it('lets owner, manager and cashier add one, never a waiter; only a cashier needs a PIN', () => {
    expect(canAddOpenItem(['admin'])).toBe(true);
    expect(canAddOpenItem(['manager'])).toBe(true);
    expect(canAddOpenItem(['cashier'])).toBe(true);
    expect(canAddOpenItem(['waiter'])).toBe(false);
    expect(canAddOpenItem([])).toBe(false);
    expect(needsOpenPin(['cashier'])).toBe(true);
    expect(needsOpenPin(['cashier', 'manager'])).toBe(false);
    expect(needsOpenPin(['admin'])).toBe(false);
  });

  it('checks name, price and quantity', () => {
    expect(checkOpenItem({ name: 'Cake decoration', price: '350', quantity: 1 }, 2000)).toBeNull();
    expect(checkOpenItem({ name: '   ', price: '350', quantity: 1 }, 2000).key).toBe('openItem.badName');
    expect(checkOpenItem({ name: 'x'.repeat(61), price: '350', quantity: 1 }, 2000).key).toBe('openItem.badName');
    expect(checkOpenItem({ name: 'x', price: '', quantity: 1 }, 2000).key).toBe('openItem.badPrice');
    expect(checkOpenItem({ name: 'x', price: '0', quantity: 1 }, 2000).key).toBe('openItem.badPrice');
    expect(checkOpenItem({ name: 'x', price: '-5', quantity: 1 }, 2000).key).toBe('openItem.badPrice');
    expect(checkOpenItem({ name: 'x', price: '2000.5', quantity: 1 }, 2000)).toEqual({ key: 'openItem.badPrice', values: { max: 2000 } });
    expect(checkOpenItem({ name: 'x', price: '10', quantity: 0 }, 2000).key).toBe('openItem.badQty');
    expect(checkOpenItem({ name: 'x', price: '10', quantity: 1.5 }, 2000).key).toBe('openItem.badQty');
    expect(openMax({ openItemMaxPrice: 500 })).toBe(500);
    expect(openMax(null)).toBe(DEFAULT_OPEN_MAX);
  });

  it('sends an open line with its typed name and price', () => {
    const line = { ...openCartLine({ name: ' Birthday cake decoration ', price: 350, quantity: 2 }, 1), note: ' blue ' };
    expect(line.open).toBe(true);
    expect(hasOpenLines([line])).toBe(true);
    expect(hasOpenLines([{ id: 1 }])).toBe(false);
    expect(openOrderLine(line)).toEqual({ menuItemId: 0, quantity: 2, note: 'blue', openName: 'Birthday cake decoration', openPrice: 350 });
  });

  it('keeps an open line when a held order comes back', () => {
    const open = openCartLine({ name: 'Extra plate', price: 30, quantity: 1 }, 1);
    const { lines, dropped } = resumeLines({ lines: [open] }, []);
    expect(lines).toEqual([open]);
    expect(dropped).toEqual([]);
  });

  it('has every text in English, Hindi and Gujarati', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('openItem.') || k.startsWith('settings.openItem'));
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) {
      expect(hi[k], k).toBeTruthy();
      expect(gu[k], k).toBeTruthy();
    }
  });
});

describe('OpenItemDialog', () => {
  it('adds the item when name and price are fine', () => {
    const onAdd = vi.fn();
    show({ onAdd });
    fill('Birthday cake decoration', '350', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledWith({ name: 'Birthday cake decoration', price: 350, quantity: 2 }, '');
  });

  it('refuses an empty name and a price above the limit', () => {
    const onAdd = vi.fn();
    show({ onAdd, maxPrice: 500 });
    fill('', '100');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent(en['openItem.badName']);
    fill('Cake', '501');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('500');
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('asks a cashier for the manager PIN', () => {
    const onAdd = vi.fn();
    show({ onAdd, needsPin: true });
    fill('Cake', '100');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent(en['approval.pinRequired']);
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Manager PIN'), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledWith({ name: 'Cake', price: 100, quantity: 1 }, '4321');
  });

  it('asks only for the PIN when a held open item is placed', () => {
    const onPin = vi.fn();
    show({ onPin, pinOnly: true });
    expect(screen.queryByLabelText('Name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(onPin).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Manager PIN'), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(onPin).toHaveBeenCalledWith('4321');
  });
});
