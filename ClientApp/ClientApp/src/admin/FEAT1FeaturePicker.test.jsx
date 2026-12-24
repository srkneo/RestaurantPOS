// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import FeaturePicker from './FeaturePicker';
import { billingOf, changeBilling, shownFeatures } from './featureRules';

// FEAT1 (24 Dec 2026): a grocery store has no restaurant features to tick, and the ways of billing are round buttons: one at a time.
const f = (key, name, group, dependsOn = []) => ({ key, name, description: name, group, dependsOn });
const FEATURES = [
  f('tables', 'Tables', 'orders'), f('kitchen-screen', 'Kitchen screen', 'orders'), f('tokens', 'Tokens', 'orders'),
  f('qr-ordering', 'QR ordering', 'orders', ['tables']), f('loyalty', 'Loyalty', 'food'), f('stock', 'Stock', 'food'),
  f('recipes', 'Recipes', 'food', ['stock']), f('simple-counter', 'Simple counter', 'counter'), f('shifts', 'Shifts', 'any'),
  f('expenses', 'Expenses', 'any'), f('retail', 'Grocery billing', 'grocery'), f('pharmacy', 'Pharmacy', 'grocery', ['retail']),
];
const GROCERY_TYPE = { key: 'grocery', grocery: true, capabilities: ['simple-counter', 'shifts', 'expenses', 'retail'] };
const BAKERY = { key: 'bakery', grocery: false, capabilities: ['stock', 'simple-counter', 'shifts'] };

let last;
function Host({ type, start }) {
  const [value, setValue] = useState(start);
  last = value;
  return <I18nProvider><FeaturePicker idPrefix="x" type={type} features={FEATURES} value={value} onChange={setValue} /></I18nProvider>;
}
const boxes = () => screen.getAllByRole('checkbox').map((b) => b.labels[0].textContent);
const radio = (name) => screen.getByRole('radio', { name });

afterEach(cleanup);

describe('FEAT1 features that fit the shop', () => {
  it('a grocery store sees only what fits it; what it cannot tick is not there (neg)', () => {
    render(<Host type={GROCERY_TYPE} start={GROCERY_TYPE.capabilities} />);
    expect(boxes()).toEqual(['Shifts', 'Expenses', 'Pharmacy']);
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(radio(/^Grocery billing/)).toBeChecked();
    expect(screen.getByTestId('feature-grocery-has')).toHaveTextContent('already part of Grocery billing');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Expenses' }));
    expect(last).toEqual(['simple-counter', 'shifts', 'retail']);
  });

  it('a bakery chooses one way of billing: the kitchen comes on and the quick counter goes off, and back', () => {
    render(<Host type={BAKERY} start={BAKERY.capabilities} />);
    expect(radio(/^Quick counter/)).toBeChecked();
    expect(boxes()).toEqual(['Loyalty', 'Stock', 'Recipes', 'Shifts', 'Expenses']);
    expect(screen.queryByRole('radio', { name: /^Grocery billing/ })).toBeNull();
    fireEvent.click(radio(/^Orders and kitchen/));
    expect(last).toEqual(['kitchen-screen', 'tokens', 'stock', 'shifts']);
    expect(radio(/^Quick counter/)).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'QR ordering' }));
    expect(last).toEqual(['tables', 'kitchen-screen', 'tokens', 'qr-ordering', 'stock', 'shifts']);
    // What needs another feature stands right under it.
    expect(boxes().slice(0, 4)).toEqual(['Tables', 'QR ordering', 'Kitchen screen', 'Tokens']);
    expect(screen.getByRole('checkbox', { name: 'QR ordering' }).parentElement).toHaveClass('pos-feature-under');
    expect(screen.getByRole('checkbox', { name: 'Tables' }).parentElement).not.toHaveClass('pos-feature-under');
    fireEvent.click(radio(/^Quick counter/));
    expect(last).toEqual(['stock', 'simple-counter', 'shifts']);
  });

  it('an older business with both sides says so, keeps everything until one is chosen, then drops what does not fit', () => {
    render(<Host type={undefined} start={['tables', 'loyalty', 'shifts', 'retail']} />);
    expect(screen.getByTestId('feature-mixed')).toBeInTheDocument();
    screen.getAllByRole('radio').forEach((r) => expect(r).not.toBeChecked());
    expect(boxes()).toHaveLength(FEATURES.length);
    fireEvent.click(radio(/^Grocery billing/));
    expect(last).toEqual(['simple-counter', 'shifts', 'retail']);
    expect(screen.queryByTestId('feature-mixed')).toBeNull();
  });

  it('works out the way of billing and switches without losing what fits every shop', () => {
    expect(billingOf(FEATURES, [])).toBe('orders');
    expect(billingOf(FEATURES, ['tables', 'simple-counter'])).toBe('mixed');
    expect(billingOf(FEATURES, ['stock', 'simple-counter'])).toBe('counter');
    expect(changeBilling(FEATURES, ['simple-counter', 'expenses', 'retail', 'pharmacy'], 'orders')).toEqual(['kitchen-screen', 'tokens', 'expenses']);
    expect(changeBilling(FEATURES, ['tables', 'stock'], 'orders')).toEqual(['tables', 'stock']);
    // A server without groups (older) shows every feature.
    expect(shownFeatures(FEATURES.map(({ group, ...rest }) => rest), 'orders')).toHaveLength(FEATURES.length);
  });
});
