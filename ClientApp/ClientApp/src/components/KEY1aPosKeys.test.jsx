// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';
import { posKeyAction, nextTileIndex, nextLineIndex } from './posKeys';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// KEY1a (Mahesh, 11 Dec): every POS key does what its button does; letters, +, - and Delete do nothing while typing;
// a waiter without bill rights gets nothing from F9 / F10; the help window lists the keys; hints follow the setting.
const RESTAURANT = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'DineIn',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};
const COUNTER = { ...RESTAURANT, dineInEnabled: false, defaultOrderType: 'Takeaway' };
const TEA = { id: 7, name: 'Tea', price: 20, category: 'Drinks', isVeg: true, variants: [], addOns: [], shortCode: 'T1' };
const SAMOSA = { id: 8, name: 'Samosa', price: 15, category: 'Snacks', isVeg: true, variants: [], addOns: [], shortCode: 'S1' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function stubApi({ roles = null, settings = RESTAURANT } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    calls.push({ url, method, body: options?.body });
    if (url === '/api/auth/me') {
      return roles
        ? { ok: true, status: 200, json: async () => ({ email: `${roles[0]}@test.local`, roles }) }
        : { ok: false, status: 401, json: async () => ({}) };
    }
    if (url === '/api/menuitems') return { ok: true, json: async () => [TEA, SAMOSA] };
    if (url === '/api/tables') return { ok: true, json: async () => (settings.dineInEnabled ? [{ id: 1, tableNumber: '1', status: 'Free' }] : []) };
    if (url === '/api/store/settings') return { ok: true, json: async () => settings };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
    if (url === '/api/orders' && method === 'POST') return { ok: true, status: 200, json: async () => ({ orderId: 21, tokenNumber: 4 }) };
    if (url === '/api/orders/21/bill' && method === 'POST') return { ok: true, status: 201, json: async () => ({ id: 77, amountDue: 20 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

function renderPos(withAuth = false) {
  const pos = <ToastProvider><POSMenu /></ToastProvider>;
  return render(
    <MemoryRouter initialEntries={['/pos']}>
      <I18nProvider>{withAuth ? <AuthProvider>{pos}</AuthProvider> : pos}</I18nProvider>
    </MemoryRouter>,
  );
}

const posts = (calls, url) => calls.filter((c) => c.url === url && c.method === 'POST');
// The menu is loaded again once the POS knows who is signed in; keys do nothing while it loads.
const signedIn = (calls) => waitFor(() => expect(calls.filter((c) => c.url === '/api/menuitems').length).toBeGreaterThan(1), { timeout: 5000 });
const press = (key, extra = {}, target = document.body) => fireEvent.keyDown(target, { key, ...extra });
const pickedQty = () => document.querySelector('.pos-line-selected .pos-qty')?.textContent;
const box = (id = 'box', tag = 'input') => {
  const el = document.createElement(tag);
  el.id = id;
  return el;
};

describe('KEY1a posKeyAction', () => {
  it('F-keys and Ctrl keys work everywhere, also while typing in a box', () => {
    const input = box();
    expect(posKeyAction({ key: 'F2', target: input })).toBe('code');
    expect(posKeyAction({ key: 'F3', target: input })).toBe('search');
    expect(posKeyAction({ key: 'f', ctrlKey: true, target: input })).toBe('search');
    expect(posKeyAction({ key: 'F4', target: input })).toBe('type');
    expect(posKeyAction({ key: 'F6', target: input })).toBe('table');
    expect(posKeyAction({ key: 'F8', target: input })).toBe('place');
    expect(posKeyAction({ key: 'Enter', ctrlKey: true, target: input })).toBe('place');
    expect(posKeyAction({ key: 'F9', target: input })).toBe('placeBill');
    expect(posKeyAction({ key: 'Enter', ctrlKey: true, shiftKey: true, target: input })).toBe('placeBill');
    expect(posKeyAction({ key: 'F10', target: input })).toBe('bill');
    expect(posKeyAction({ key: 'b', ctrlKey: true, target: input })).toBe('bill');
    expect(posKeyAction({ key: 'ArrowUp', ctrlKey: true, target: input })).toBe('linePrev');
    expect(posKeyAction({ key: 'ArrowDown', ctrlKey: true, target: input })).toBe('lineNext');
    expect(posKeyAction({ key: '3', code: 'Digit3', altKey: true, target: input })).toBe('category:3');
    expect(posKeyAction({ key: 'F1', target: document.body })).toBe('help');
  });

  it('letters, +, -, / and Delete do nothing while typing; outside a box they act', () => {
    for (const key of ['n', 'N', '+', '-', '/', '?', 'Delete']) {
      expect(posKeyAction({ key, target: box() })).toBeNull();
      expect(posKeyAction({ key, target: box('note', 'textarea') })).toBeNull();
    }
    expect(posKeyAction({ key: '+', target: document.body })).toBe('qtyUp');
    expect(posKeyAction({ key: '-', target: document.body })).toBe('qtyDown');
    expect(posKeyAction({ key: 'Delete', target: document.body })).toBe('lineRemove');
    expect(posKeyAction({ key: 'n', target: document.body })).toBe('lineNote');
    expect(posKeyAction({ key: '/', target: document.body })).toBe('code');
    expect(posKeyAction({ key: '?', target: document.body })).toBe('help');
  });

  it('keys the browser owns are left to the browser', () => {
    for (const key of ['n', 't', 'w', 'r', 'l', 'p']) expect(posKeyAction({ key, ctrlKey: true, target: document.body })).toBeNull();
    for (const key of ['F5', 'F11', 'F12']) expect(posKeyAction({ key, target: document.body })).toBeNull();
    expect(posKeyAction({ key: 'f', code: 'KeyF', altKey: true, target: document.body })).toBeNull();
    expect(posKeyAction({ key: 'F8', ctrlKey: true, target: document.body })).toBeNull();
  });

  it('Down from search or short code goes into the tiles; arrows and Esc on a tile', () => {
    expect(posKeyAction({ key: 'ArrowDown', target: box('pos-search') })).toBe('tiles');
    expect(posKeyAction({ key: 'ArrowDown', target: box('pos-code') })).toBe('tiles');
    expect(posKeyAction({ key: 'ArrowDown', target: box('pos-customer') })).toBeNull();
    // FOCUS1: after a search Tab and Enter go to the first dish found; an empty search box keeps its normal Tab.
    const searched = Object.assign(box('pos-search'), { value: 'rice' });
    expect(posKeyAction({ key: 'Tab', target: searched })).toBe('tiles');
    expect(posKeyAction({ key: 'Enter', target: searched })).toBe('tiles');
    expect(posKeyAction({ key: 'Tab', shiftKey: true, target: searched })).toBeNull();
    expect(posKeyAction({ key: 'Tab', target: box('pos-search') })).toBeNull();
    expect(posKeyAction({ key: 'Tab', target: Object.assign(box('pos-code'), { value: '12' }) })).toBeNull();
    const tile = document.createElement('button');
    tile.className = 'pos-item';
    expect(posKeyAction({ key: 'ArrowRight', target: tile })).toBe('tile:ArrowRight');
    expect(posKeyAction({ key: 'ArrowUp', target: tile })).toBe('tile:ArrowUp');
    expect(posKeyAction({ key: 'Escape', target: tile })).toBe('tileExit');
    expect(posKeyAction({ key: '+', target: tile })).toBe('qtyUp');
  });

  it('nextTileIndex moves in the grid and Up from the top row leaves it', () => {
    expect(nextTileIndex(0, 'ArrowRight', 7, 3)).toBe(1);
    expect(nextTileIndex(1, 'ArrowLeft', 7, 3)).toBe(0);
    expect(nextTileIndex(0, 'ArrowLeft', 7, 3)).toBe(0);
    expect(nextTileIndex(1, 'ArrowDown', 7, 3)).toBe(4);
    expect(nextTileIndex(5, 'ArrowDown', 7, 3)).toBe(5);
    expect(nextTileIndex(4, 'ArrowUp', 7, 3)).toBe(1);
    expect(nextTileIndex(2, 'ArrowUp', 7, 3)).toBe(-1);
    expect(nextTileIndex(6, 'ArrowRight', 7, 3)).toBe(6);
    expect(nextTileIndex(-1, 'ArrowRight', 7, 0)).toBe(0);
  });

  it('nextLineIndex picks the first or last line, then moves and stops at the ends', () => {
    expect(nextLineIndex(-1, 1, 3)).toBe(0);
    expect(nextLineIndex(-1, -1, 3)).toBe(2);
    expect(nextLineIndex(0, -1, 3)).toBe(0);
    expect(nextLineIndex(1, 1, 3)).toBe(2);
    expect(nextLineIndex(2, 1, 3)).toBe(2);
  });
});

describe('KEY1a on the POS screen', () => {
  it('F2, code + Enter twice, F6 with a table number + Enter, F8 places the order', async () => {
    const calls = stubApi();
    renderPos();
    await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 });
    press('F2');
    const code = screen.getByLabelText('Short code');
    expect(code).toHaveFocus();
    fireEvent.change(code, { target: { value: 't1' } });
    fireEvent.keyDown(code, { key: 'Enter' });
    fireEvent.change(code, { target: { value: 'T1' } });
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(screen.getByText('Total, 2 items')).toBeInTheDocument();

    press('F6');
    const tables = screen.getByRole('dialog', { name: 'Tables' });
    const number = within(tables).getByLabelText('Table number');
    expect(number).toHaveFocus();
    fireEvent.change(number, { target: { value: '9' } });
    fireEvent.keyDown(number, { key: 'Enter' });
    expect(await screen.findByText('No table 9')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Tables' })).toBeInTheDocument();
    fireEvent.change(number, { target: { value: '1' } });
    fireEvent.keyDown(number, { key: 'Enter' });
    expect(screen.queryByRole('dialog', { name: 'Tables' })).not.toBeInTheDocument();

    press('F8');
    expect(await screen.findByText('Order placed. Token 4')).toBeInTheDocument();
    expect(posts(calls, '/api/orders')).toHaveLength(1);
    const body = JSON.parse(posts(calls, '/api/orders')[0].body);
    expect(body.table).toBe(1);
    expect(body.items).toEqual([{ menuItemId: 7, quantity: 2, note: null }]);
  });

  it('Ctrl+Down picks a line; + and - change it, N opens its note, Delete removes it; nothing while typing', async () => {
    stubApi();
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Samosa' }));
    press('ArrowDown', { ctrlKey: true });
    expect(document.querySelector('.pos-line-selected')).toHaveTextContent('Tea');
    press('+');
    expect(pickedQty()).toBe('2');
    press('-');
    expect(pickedQty()).toBe('1');

    // Typing in the search box: + and Delete belong to the text, not to the order.
    const search = screen.getByLabelText('Search menu');
    search.focus();
    press('+', {}, search);
    press('Delete', {}, search);
    expect(pickedQty()).toBe('1');

    // Ctrl keys work in a box and leave it, so the next keys act on the line.
    press('ArrowDown', { ctrlKey: true }, search);
    expect(document.querySelector('.pos-line-selected')).toHaveTextContent('Samosa');
    expect(search).not.toHaveFocus();
    press('n');
    await waitFor(() => expect(document.activeElement).toHaveClass('pos-note'), { timeout: 5000 });
    press('n', {}, document.activeElement);
    expect(document.activeElement).toHaveClass('pos-note');

    press('ArrowUp', { ctrlKey: true }, document.activeElement);
    expect(document.querySelector('.pos-line-selected')).toHaveTextContent('Tea');
    press('Delete');
    expect(screen.queryByText('Tea', { selector: '.pos-line-name' })).not.toBeInTheDocument();
    expect(screen.getByText('Samosa', { selector: '.pos-line-name' })).toBeInTheDocument();
  });

  it('F3 and Down go into the tiles, arrows move, Up from the top and Esc go back; Alt+digit picks a category; F4 switches the type', async () => {
    stubApi();
    renderPos();
    const tea = await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 });
    const code = screen.getByLabelText('Short code');
    press('F3');
    const search = screen.getByLabelText('Search menu');
    expect(search).toHaveFocus();
    press('ArrowDown', {}, search);
    expect(tea).toHaveFocus();
    press('ArrowRight', {}, tea);
    const samosa = screen.getByRole('button', { name: 'Add Samosa' });
    expect(samosa).toHaveFocus();
    press('ArrowUp', {}, samosa); // one column in the test page
    expect(tea).toHaveFocus();
    press('ArrowUp', {}, tea);
    expect(code).toHaveFocus();
    press('ArrowDown', {}, code);
    expect(tea).toHaveFocus();
    press('Escape', {}, tea);
    expect(code).toHaveFocus();

    press('2', { altKey: true, code: 'Digit2' });
    expect(screen.getByRole('button', { name: 'Snacks' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Add Tea' })).not.toBeInTheDocument();
    press('9', { altKey: true, code: 'Digit9' }); // no 9th category: nothing changes
    expect(screen.getByRole('button', { name: 'Snacks' })).toHaveAttribute('aria-pressed', 'true');
    press('0', { altKey: true, code: 'Digit0' });
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Add Tea' })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Dine-in' })).toHaveAttribute('aria-pressed', 'true');
    press('F4');
    expect(screen.getByRole('button', { name: 'Takeaway' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('Table')).not.toBeInTheDocument();
    press('F6'); // takeaway has no table: F6 does nothing
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('FOCUS1 after a search Tab goes to the first dish found, Shift+Tab and Esc go back to the search', async () => {
    stubApi();
    renderPos();
    await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 });
    const search = screen.getByLabelText('Search menu');
    fireEvent.change(search, { target: { value: 'samo' } });
    search.focus();
    press('Tab', {}, search);
    const samosa = screen.getByRole('button', { name: 'Add Samosa' });
    expect(samosa).toHaveFocus();
    press('Tab', { shiftKey: true }, samosa);
    expect(search).toHaveFocus();
    press('Enter', {}, search);
    expect(samosa).toHaveFocus();
    press('Escape', {}, samosa);
    expect(search).toHaveFocus();
    // Nothing found: Tab keeps its normal way.
    fireEvent.change(search, { target: { value: 'zzz' } });
    press('Tab', {}, search);
    expect(search).toHaveFocus();
  });

  it('F1 lists the keys; the hints setting shows keys on the buttons without changing their names; Esc and F1 close', async () => {
    stubApi();
    renderPos();
    await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 });
    expect(screen.getByRole('button', { name: 'Place order' })).not.toHaveTextContent('F8');
    press('F1');
    const help = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(help).getByText('Place order (KOT)')).toBeInTheDocument();
    expect(within(help).getByText('Place order & print bill')).toBeInTheDocument();
    expect(within(help).getByText('Choose table: type its number + Enter')).toBeInTheDocument();
    expect(within(help).getByText('Short code box')).toBeInTheDocument();
    fireEvent.click(within(help).getByLabelText('Show shortcut hints on this device'));
    expect(localStorage.getItem('pos-shortcut-hints')).toBe('on');
    press('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Place order' })).toHaveTextContent('F8');

    press('?');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).getByLabelText('Show shortcut hints on this device'));
    expect(localStorage.getItem('pos-shortcut-hints')).toBe('off');
    press('F1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Place order' })).not.toHaveTextContent('F8');
  });

  it('a cashier: F9 places the order and makes the bill, F10 opens the bill window of that order', async () => {
    const calls = stubApi({ roles: ['cashier'], settings: COUNTER });
    vi.stubGlobal('open', vi.fn());
    renderPos(true);
    await signedIn(calls);
    fireEvent.click(await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 }));
    press('F9');
    await waitFor(() => expect(posts(calls, '/api/orders/21/bill')).toHaveLength(1), { timeout: 5000 });
    expect(posts(calls, '/api/orders')).toHaveLength(1);
    press('F10');
    expect(await screen.findByRole('dialog', { name: /^Bill/ })).toBeInTheDocument();
  });

  it('a waiter without bill rights gets nothing from F9, Ctrl+Shift+Enter, F10 or Ctrl+B, and the help window leaves them out', async () => {
    const calls = stubApi({ roles: ['waiter'], settings: COUNTER });
    renderPos(true);
    await signedIn(calls);
    fireEvent.click(await screen.findByRole('button', { name: 'Add Tea' }, { timeout: 5000 }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'KOT & bill' })).not.toBeInTheDocument(), { timeout: 5000 });
    press('F9');
    press('Enter', { ctrlKey: true, shiftKey: true });
    expect(posts(calls, '/api/orders')).toHaveLength(0);
    press('F8');
    expect(await screen.findByText('Order placed. Token 4')).toBeInTheDocument();
    expect(posts(calls, '/api/orders')).toHaveLength(1);
    press('F10');
    press('b', { ctrlKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(posts(calls, '/api/orders/21/bill')).toHaveLength(0);
    press('F1');
    const help = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(help).queryByText('Place order & print bill')).not.toBeInTheDocument();
    expect(within(help).queryByText('Bill / pay window for this order')).not.toBeInTheDocument();
    expect(within(help).queryByText('Choose table: type its number + Enter')).not.toBeInTheDocument();
    expect(within(help).getByText('Place order (KOT)')).toBeInTheDocument();
  });
});
