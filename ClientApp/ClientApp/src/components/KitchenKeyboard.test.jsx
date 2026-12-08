// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import KitchenDisplay from './KitchenDisplay';
import TokenDisplay from './TokenDisplay';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// KDS2: the kitchen screen works with a TV remote or a keyboard, and keeps the screen on.
const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();

function mockApi(orders) {
  const puts = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (options?.method === 'PUT') {
      puts.push({ url, body: JSON.parse(options.body) });
      return { ok: true, status: 200, json: async () => ({}) };
    }
    if (url === '/api/orders') return { ok: true, json: async () => orders };
    return { ok: false, json: async () => ({}) };
  }));
  return puts;
}

const threeOrders = () => [
  { id: 1, tokenNumber: 101, tableId: 1, status: 'Received', version: 1, createdAt: minutesAgo(9), items: [{ id: 1, quantity: 1, itemName: 'Dal Fry' }] },
  { id: 2, tokenNumber: 102, tableId: 2, status: 'Received', version: 1, createdAt: minutesAgo(5), items: [] },
  { id: 3, tokenNumber: 103, tableId: 3, status: 'Received', version: 1, createdAt: minutesAgo(1), items: [] },
];

function renderKitchen() {
  return render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);
}

const card = (token) => screen.getByRole('article', { name: `Token ${token}` });
const press = (key) => fireEvent.keyDown(document.activeElement || document.body, { key });

function setWakeLock(value) {
  Object.defineProperty(window.navigator, 'wakeLock', { value, configurable: true, writable: true });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete window.navigator.wakeLock;
  document.querySelectorAll('[data-test-extra]').forEach((n) => n.remove());
});

describe('KDS2 kitchen screen with a TV remote or keyboard', () => {
  it('the oldest ticket gets focus when the page opens; arrows move between tickets', async () => {
    mockApi(threeOrders());
    renderKitchen();
    await screen.findByRole('article', { name: 'Token 101' });
    await waitFor(() => expect(card(101)).toHaveFocus());
    press('ArrowRight');
    expect(card(102)).toHaveFocus();
    press('ArrowDown');
    expect(card(103)).toHaveFocus();
    press('ArrowDown');
    expect(card(103)).toHaveFocus();
    press('ArrowLeft');
    expect(card(102)).toHaveFocus();
    press('ArrowUp');
    expect(card(101)).toHaveFocus();
    press('ArrowUp');
    expect(card(101)).toHaveFocus();
    expect(card(101)).toHaveAttribute('tabindex', '0');
  });

  it('number keys 1-9 focus that ticket; a number with no ticket does nothing', async () => {
    mockApi(threeOrders());
    renderKitchen();
    await waitFor(() => expect(card(101)).toHaveFocus());
    press('3');
    expect(card(103)).toHaveFocus();
    press('9');
    expect(card(103)).toHaveFocus();
    press('2');
    expect(card(102)).toHaveFocus();
  });

  it('Enter (remote OK) starts cooking, then marks ready with the same calls as a tap; focus moves to the next ticket', async () => {
    const puts = mockApi(threeOrders());
    renderKitchen();
    await waitFor(() => expect(card(101)).toHaveFocus());
    press('Enter');
    await waitFor(() => expect(within(card(101)).getByText('Cooking')).toBeInTheDocument());
    expect(puts[0]).toEqual({ url: '/api/orders/1/status', body: { status: 'Preparing', version: 1 } });
    expect(card(101)).toHaveFocus();
    press('Enter');
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Token 101' })).not.toBeInTheDocument());
    expect(puts[1]).toEqual({ url: '/api/orders/1/status', body: { status: 'Ready', version: 2 } });
    await waitFor(() => expect(card(102)).toHaveFocus());
  });

  it('keys do nothing while a dialog is open', async () => {
    const puts = mockApi(threeOrders());
    renderKitchen();
    await waitFor(() => expect(card(101)).toHaveFocus());
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('data-test-extra', '1');
    document.body.appendChild(dialog);
    press('ArrowRight');
    expect(card(101)).toHaveFocus();
    press('Enter');
    press('3');
    expect(card(101)).toHaveFocus();
    expect(puts).toHaveLength(0);
  });

  it('keys typed in a text box are left alone', async () => {
    const puts = mockApi(threeOrders());
    renderKitchen();
    await waitFor(() => expect(card(101)).toHaveFocus());
    const input = document.createElement('input');
    input.setAttribute('data-test-extra', '1');
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    fireEvent.keyDown(input, { key: '2' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveFocus();
    expect(puts).toHaveLength(0);
  });

  it('Enter on a button inside a ticket is left to the button (no second status call)', async () => {
    const puts = mockApi(threeOrders());
    renderKitchen();
    await waitFor(() => expect(card(101)).toHaveFocus());
    const start = within(card(101)).getByRole('button', { name: 'Start cooking' });
    start.focus();
    fireEvent.keyDown(start, { key: 'Enter' });
    expect(puts).toHaveLength(0);
  });
});

describe('KDS2 screen stays on', () => {
  it('asks for a screen wake lock on the kitchen screen, again when the tab is shown, and lets it go on leave', async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release }));
    setWakeLock({ request });
    mockApi([]);
    const view = renderKitchen();
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    view.unmount();
    await waitFor(() => expect(release).toHaveBeenCalled());
    delete document.visibilityState;
  });

  it('works without Wake Lock (older browsers) and when the browser refuses it', async () => {
    mockApi(threeOrders());
    renderKitchen();
    expect(await screen.findByRole('article', { name: 'Token 101' })).toBeInTheDocument();
    cleanup();
    setWakeLock({ request: vi.fn(async () => { throw new DOMException('battery saver', 'NotAllowedError'); }) });
    renderKitchen();
    expect(await screen.findByRole('article', { name: 'Token 101' })).toBeInTheDocument();
  });

  it('the token screen keeps the screen on too', async () => {
    const request = vi.fn(async () => ({ release: vi.fn(async () => {}) }));
    setWakeLock({ request });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [] })));
    render(<MemoryRouter><I18nProvider><TokenDisplay /></I18nProvider></MemoryRouter>);
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
  });
});
