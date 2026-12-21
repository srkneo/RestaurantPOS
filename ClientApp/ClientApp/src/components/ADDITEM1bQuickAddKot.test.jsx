// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import QuickAddItemsPanel from './QuickAddItemsPanel';

const printDocument = vi.fn(() => Promise.resolve());
const autoPrint = { on: false };
vi.mock('../print/directPrint', () => ({ printDocument: (...args) => printDocument(...args) }));
vi.mock('../print/autoPrint', () => ({ autoPrintAllowed: () => autoPrint.on }));

// ADDITEM1b: weighed dishes (sellUnit kg/litre) and dishes with add-on groups say Use POS; a saved round prints its KOT
// only when this device has auto-print KOT on.
const MENU = [
  { id: 1, name: 'Chaas', price: 50, isAvailable: true },
  { id: 2, name: 'Paneer Loose', price: 400, isAvailable: true, sellUnit: 'kg' },
  { id: 3, name: 'Milk', price: 60, isAvailable: true, sellUnit: 'litre' },
  { id: 4, name: 'Custom Pizza', price: 250, isAvailable: true, groups: [{ id: 9, name: 'Crust', minChoices: 1, maxChoices: 1, choices: [] }] },
  { id: 5, name: 'Samosa', price: 40, isAvailable: true, sellUnit: 'piece' },
];

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
    calls.push({ url, opts });
    if (url === '/api/orders/12' && (!opts || !opts.method)) return { ok: true, json: async () => ({ id: 12, version: 3, items: [] }) };
    if (url === '/api/menuitems') return { ok: true, json: async () => MENU };
    if (url === '/api/orders/12/add-items') return { ok: true, json: async () => ({ id: 12, items: [{ round: 1 }, { round: 2 }] }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderPanel = () => render(<I18nProvider><QuickAddItemsPanel orderId={12} onDone={() => {}} onCancel={() => {}} /></I18nProvider>);

beforeEach(() => { printDocument.mockClear(); autoPrint.on = false; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ADDITEM1b quick add weight, groups and KOT', () => {
  it('weighed and add-on group dishes are disabled; a piece dish can be added', async () => {
    mockApi();
    renderPanel();
    expect(await screen.findByRole('button', { name: /Paneer Loose/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Milk/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Custom Pizza/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Samosa/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Chaas/ })).toBeEnabled();
  });

  it('prints the new round KOT when auto-print KOT is on', async () => {
    autoPrint.on = true;
    const calls = mockApi();
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /Chaas/ }));
    fireEvent.click(screen.getByTestId('quick-add-panel').querySelector('.btn-primary'));
    await waitFor(() => expect(printDocument).toHaveBeenCalledTimes(1));
    expect(printDocument.mock.calls[0][0]).toMatchObject({ kind: 'kot', id: 12, round: 2 });
    expect(calls.filter((c) => c.url === '/api/orders/12/add-items')).toHaveLength(1);
  });

  it('prints nothing when auto-print KOT is off (negative)', async () => {
    const calls = mockApi();
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /Chaas/ }));
    fireEvent.click(screen.getByTestId('quick-add-panel').querySelector('.btn-primary'));
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/orders/12/add-items')).toHaveLength(1));
    expect(printDocument).not.toHaveBeenCalled();
  });
});
