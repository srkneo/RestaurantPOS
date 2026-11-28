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

const STOCK_OFF = 'Stock is not in your plan. Ask your provider to switch it on.';
const RECIPES_OFF = 'Recipes is not in your plan. Ask your provider to switch it on.';
const stock = [{ id: 1, name: 'Milk', unit: 'l', quantity: 10, lowLevel: 0, costPerUnit: null, isLow: false }];

const stub = (stockAnswer, recipeAnswer) => {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const [status, body] = url === '/api/stock' ? stockAnswer : recipeAnswer;
    return { ok: status < 300, status, json: async () => body };
  }));
};

const show = () => render(
  <I18nProvider><ToastProvider><RecipeDialog item={{ id: 7, name: 'Masala Chai' }} onClose={() => {}} /></ToastProvider></I18nProvider>,
);

// C7c: the recipe and stock calls answer 403 with a message when the business does not have the feature.
describe('Recipe dialog when the feature is switched off', () => {
  it('recipes off: shows the recipes message and Save recipe stays disabled', async () => {
    stub([200, stock], [403, { message: RECIPES_OFF, capability: 'recipes' }]);
    show();
    expect(await screen.findByText(RECIPES_OFF)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeDisabled();
  });

  it('stock and recipes off: the recipe message wins', async () => {
    stub([403, { message: STOCK_OFF, capability: 'stock' }], [403, { message: RECIPES_OFF, capability: 'recipes' }]);
    show();
    expect(await screen.findByText(RECIPES_OFF)).toBeInTheDocument();
    expect(screen.queryByText(STOCK_OFF)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeDisabled();
  });

  it('only stock refused: shows the stock message', async () => {
    stub([403, { message: STOCK_OFF, capability: 'stock' }], [200, []]);
    show();
    expect(await screen.findByText(STOCK_OFF)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeDisabled();
  });

  it('a 403 without a message shows the general error', async () => {
    stub([200, stock], [403, null]);
    show();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeDisabled();
  });

  it('feature on: Save recipe is enabled and no plan message is shown', async () => {
    stub([200, stock], [200, []]);
    show();
    expect(await screen.findByLabelText('Stock item 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeEnabled();
    expect(screen.queryByText(RECIPES_OFF)).not.toBeInTheDocument();
  });
});
