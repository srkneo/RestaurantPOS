// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import KitchenDisplay from './KitchenDisplay';
import { handlers } from '../test/signalr-mock';
import { formatTimer, kitchenStage } from '../ui/format';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// KDS4 (Mahesh, 10 Dec): order type, KOT number, MM:SS timer, who placed it; orange at the owner's Late after, red at twice it.
const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();

function stub(orders, settings) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/orders') return { ok: true, json: async () => orders };
    if (url === '/api/store/settings') return settings ? { ok: true, json: async () => settings } : { ok: false, json: async () => ({}) };
    return { ok: false, json: async () => ({}) };
  }));
}

function renderKitchen() {
  render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('KDS4 timer and stage helpers', () => {
  it('formats MM:SS from a server time and never goes below 00:00', () => {
    const now = Date.parse('2026-11-14T07:12:05Z');
    expect(formatTimer('2026-11-14T07:00:00Z', now)).toBe('12:05');
    expect(formatTimer('2026-11-14T05:00:00Z', now)).toBe('132:05');
    expect(formatTimer('2026-11-14T07:20:00Z', now)).toBe('00:00');
    expect(formatTimer(null, now)).toBe('00:00');
  });

  it('is new before Late after, late (orange) from it and very late (red) from twice it', () => {
    expect(kitchenStage(14, 15)).toBe('new');
    expect(kitchenStage(15, 15)).toBe('waiting');
    expect(kitchenStage(29, 15)).toBe('waiting');
    expect(kitchenStage(30, 15)).toBe('late');
    expect(kitchenStage(10, 5)).toBe('late');
    // A missing or broken setting falls back to 15 minutes.
    expect(kitchenStage(14, 0)).toBe('new');
    expect(kitchenStage(16, undefined)).toBe('waiting');
  });
});

describe('KDS4 kitchen ticket details', () => {
  it('colours tickets by the owner Late after minutes and shows the legend', async () => {
    stub([
      { id: 1, tokenNumber: 11, tableId: 1, status: 'Received', version: 1, createdAt: minutesAgo(3), items: [] },
      { id: 2, tokenNumber: 12, tableId: 2, status: 'Received', version: 1, createdAt: minutesAgo(12), items: [] },
      { id: 3, tokenNumber: 13, tableId: 3, status: 'Preparing', version: 2, createdAt: minutesAgo(25), items: [] },
    ], { lateAfterMinutes: 10 });
    renderKitchen();
    const fresh = await screen.findByRole('article', { name: 'Token 11' }, { timeout: 5000 });
    const late = screen.getByRole('article', { name: 'Token 12' });
    await waitFor(() => expect(late).toHaveClass('kds-waiting'));
    expect(within(late).getByText(/^Late, 12:[0-5]\d$/)).toBeInTheDocument();
    const veryLate = screen.getByRole('article', { name: 'Token 13' });
    expect(veryLate).toHaveClass('kds-late');
    expect(within(veryLate).getByText(/^Very late, 25:[0-5]\d$/)).toBeInTheDocument();
    expect(fresh).toHaveClass('kds-new');
    expect(within(fresh).getByText(/^New, 03:[0-5]\d$/)).toBeInTheDocument();
    const legend = screen.getByLabelText('Colours');
    expect(within(legend).getByText('Dine in')).toBeInTheDocument();
    expect(within(legend).getByText('Takeaway')).toBeInTheDocument();
    expect(within(legend).getByText('Late: 10+ min')).toBeInTheDocument();
    expect(within(legend).getByText('Very late: 20+ min')).toBeInTheDocument();
  });

  it('shows the order type, the KOT number with the round and who placed it', async () => {
    stub([
      { id: 4, tokenNumber: 41, orderType: 'DineIn', tableId: 5, table: { id: 5, tableNumber: '5' }, takenBy: 'Kiran', status: 'Received', version: 3,
        createdAt: minutesAgo(1), items: [{ id: 1, quantity: 1, itemName: 'Dal Fry', round: 1 }, { id: 2, quantity: 2, itemName: 'Roti', round: 2 }] },
      { id: 5, tokenNumber: 42, orderType: 'Takeaway', customerName: 'Asha', status: 'Received', version: 1, createdAt: minutesAgo(1), items: [] },
    ], { lateAfterMinutes: 15 });
    renderKitchen();
    const dine = await screen.findByRole('article', { name: 'Token 41' }, { timeout: 5000 });
    expect(within(dine).getByText('Dine in')).toBeInTheDocument();
    expect(within(dine).getByText('KOT 41-2')).toBeInTheDocument();
    expect(within(dine).getByText('By Kiran')).toBeInTheDocument();
    const away = screen.getByRole('article', { name: 'Token 42' });
    expect(within(away).getByText('Takeaway')).toBeInTheDocument();
    expect(within(away).getByText('KOT 42-1')).toBeInTheDocument();
    // Negative: an order without a name shows no By line.
    expect(within(away).queryByText(/^By /)).not.toBeInTheDocument();
  });

  it('uses 15 minutes when the setting cannot be read', async () => {
    stub([
      { id: 6, tokenNumber: 61, tableId: 1, status: 'Received', version: 1, createdAt: minutesAgo(14), items: [] },
      { id: 7, tokenNumber: 62, tableId: 2, status: 'Received', version: 1, createdAt: minutesAgo(16), items: [] },
    ], null);
    renderKitchen();
    expect(await screen.findByRole('article', { name: 'Token 61' }, { timeout: 5000 })).toHaveClass('kds-new');
    expect(screen.getByRole('article', { name: 'Token 62' })).toHaveClass('kds-waiting');
    expect(within(screen.getByLabelText('Colours')).getByText('Late: 15+ min')).toBeInTheDocument();
  });

  it('a new round restarts the timer and raises the KOT number', async () => {
    stub([{ id: 8, tokenNumber: 71, tableId: 1, status: 'Received', version: 1, createdAt: minutesAgo(40),
      items: [{ id: 1, quantity: 1, itemName: 'Tea', round: 1 }] }], null);
    renderKitchen();
    const card = await screen.findByRole('article', { name: 'Token 71' }, { timeout: 5000 });
    expect(card).toHaveClass('kds-late');
    act(() => {
      handlers.OrderUpdated({ id: 8, tokenNumber: 71, tableId: 1, status: 'Received', version: 2, createdAt: minutesAgo(40),
        items: [{ id: 1, quantity: 1, itemName: 'Tea', round: 1 }, { id: 2, quantity: 1, itemName: 'Bun', round: 2 }] });
    });
    const again = await screen.findByRole('article', { name: 'Token 71' });
    await waitFor(() => expect(again).toHaveClass('kds-new'));
    expect(within(again).getByText(/^New, 00:0\d$/)).toBeInTheDocument();
    expect(within(again).getByText('KOT 71-2')).toBeInTheDocument();
  });
});
