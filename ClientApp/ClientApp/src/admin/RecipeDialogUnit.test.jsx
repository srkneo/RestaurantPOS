// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RecipeDialog from './RecipeDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const stock = [{ id: 1, name: 'Paneer', unit: 'kg', quantity: 2, lowLevel: 0, costPerUnit: null, isLow: false }];

const mock = () => vi.stubGlobal('fetch', vi.fn(async (url) => {
  if (url === '/api/stock') return { ok: true, status: 200, json: async () => stock };
  return { ok: true, status: 200, json: async () => [] };
}));

const show = (item) => render(
  <I18nProvider><ToastProvider><RecipeDialog item={item} onClose={() => {}} /></ToastProvider></I18nProvider>,
);

const KG = 'Stock 1 kg sold uses. For 250 g a quarter of it is taken from stock when the order is completed.';
const LITRE = 'Stock 1 litre sold uses. For 500 ml half of it is taken from stock when the order is completed.';
const PORTION = 'Stock one portion uses. It is taken from stock when the order is completed.';

describe('FIX5 Recipe window text per sell unit', () => {
  it('an item sold by kg says what 1 kg sold uses', async () => {
    mock();
    show({ id: 7, name: 'Paneer', sellUnit: 'kg' });
    expect(await screen.findByLabelText('Stock item 1')).toBeInTheDocument();
    expect(screen.getByText(KG)).toBeInTheDocument();
    expect(screen.queryByText(PORTION)).not.toBeInTheDocument();
  });

  it('an item sold by litre says what 1 litre sold uses', async () => {
    mock();
    show({ id: 8, name: 'Milk', sellUnit: 'litre' });
    expect(await screen.findByLabelText('Stock item 1')).toBeInTheDocument();
    expect(screen.getByText(LITRE)).toBeInTheDocument();
    expect(screen.queryByText(PORTION)).not.toBeInTheDocument();
  });

  it('a piece item keeps the one portion text', async () => {
    mock();
    show({ id: 9, name: 'Masala Chai', sellUnit: 'piece' });
    expect(await screen.findByLabelText('Stock item 1')).toBeInTheDocument();
    expect(screen.getByText(PORTION)).toBeInTheDocument();
    expect(screen.queryByText(KG)).not.toBeInTheDocument();
  });

  it('an item without a sell unit keeps the one portion text', async () => {
    mock();
    show({ id: 10, name: 'Old item' });
    expect(await screen.findByLabelText('Stock item 1')).toBeInTheDocument();
    expect(screen.getByText(PORTION)).toBeInTheDocument();
  });
});
