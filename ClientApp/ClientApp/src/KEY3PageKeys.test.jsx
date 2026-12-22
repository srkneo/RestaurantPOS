// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import App from './AppRouter';
import FormDialog from './ui/FormDialog';
import { I18nProvider } from './i18n/I18nContext';
import GoTo from './ui/GoTo';
import { findPages, removeNavGroup, setNavGroup } from './ui/navRegistry';
import { pageKey, runPageKey } from './ui/pageKeys';

// KEY3 (22 Dec 2026): the whole app without a mouse.
vi.mock('@microsoft/signalr', () => import('./test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: null }));
vi.mock('./AuthContext', () => ({ AuthProvider: ({ children }) => children, useAuth: () => auth.value }));
vi.setConfig({ testTimeout: 15000 });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function open(path) {
  auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] }, loading: false, logout: vi.fn() };
  const routes = {
    '/api/me/capabilities': { capabilities: ['simple-counter', 'shifts', 'expenses', 'retail'] }, '/api/licence/status': { required: false },
    '/api/store/profile': { restaurantName: 'Demo Mart', outletName: 'Main' }, '/api/retail/products': [{ id: 1, name: 'Salt', barcodes: [] }], '/api/retail/discounts': [],
    '/api/retail/offers': [], '/api/retail/sales/held': [], '/api/retail/store': { shopName: 'Demo Mart' },
  };
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const body = routes[String(url).split('?')[0]];
    return { ok: body !== undefined, status: body === undefined ? 404 : 200, headers: { get: () => null }, json: async () => body ?? {} };
  }));
  window.history.pushState({}, '', path);
  render(<App />);
}
const key = (k, more = {}, el = document.activeElement ?? document.body) => fireEvent.keyDown(el, { key: k, code: /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : k, ...more });

describe('KEY3 what a key means', () => {
  const press = (k, more = {}) => ({ key: k, code: /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : k, target: document.body, ...more });

  it('knows the keys of every page', () => {
    expect(pageKey(press('k', { ctrlKey: true }))).toBe('goto');
    expect(pageKey(press('k', { metaKey: true }))).toBe('goto');
    expect(pageKey(press('m', { altKey: true }))).toBe('menu');
    expect(pageKey(press('n', { altKey: true }))).toBe('new');
    expect(pageKey(press('s', { ctrlKey: true }))).toBe('save');
    expect(pageKey(press('F1'))).toBe('help');
    expect(pageKey(press('?', { shiftKey: true }))).toBe('help');
    expect(pageKey(press('/'))).toBe('search');
  });

  it('leaves the browser keys, typing, a used key and an open window alone (neg)', () => {
    for (const k of ['n', 't', 'w', 'r', 'l', 'p', 'f']) expect(pageKey(press(k, { ctrlKey: true })), k).toBeNull();
    expect(pageKey(press('f', { altKey: true }))).toBeNull();
    expect(pageKey(press('F5'))).toBeNull();
    expect(pageKey(press('k', { ctrlKey: true, shiftKey: true }))).toBeNull();
    const box = document.createElement('input');
    expect(pageKey(press('?', { target: box }))).toBeNull();
    expect(pageKey(press('/', { target: box }))).toBeNull();
    expect(pageKey(press('k', { ctrlKey: true, defaultPrevented: true }))).toBeNull();
    expect(pageKey(press('k', { ctrlKey: true }), { windowOpen: true })).toBeNull();
    expect(pageKey(press('s', { ctrlKey: true }), { windowOpen: true })).toBe('save');
    // The POS and the kitchen screen show their own list of keys.
    expect(pageKey(press('F1'), { ownHelp: true })).toBeNull();
    expect(pageKey(press('k', { ctrlKey: true }), { ownHelp: true })).toBe('goto');
  });

  it('finds pages by any word of the name or group, best first', () => {
    const pages = [{ to: '/a', label: 'Stock take', group: 'Products' }, { to: '/b', label: 'Products', group: 'Products' }, { to: '/c', label: 'Khata', group: 'Money' }];
    expect(findPages(pages, '')).toHaveLength(3);
    expect(findPages(pages, 'prod').map((p) => p.to)).toEqual(['/b', '/a']);
    expect(findPages(pages, 'take prod').map((p) => p.to)).toEqual(['/a']);
    expect(findPages(pages, 'zz')).toEqual([]);
  });
});

describe('KEY3 on the page', () => {
  it('Ctrl+K opens a page by a part of its name, only pages of this person', async () => {
    open('/retail/billing');
    await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
    await screen.findByRole('button', { name: 'Products & stock' });
    key('k', { ctrlKey: true });
    const dialog = screen.getByRole('dialog', { name: 'Go to a page' });
    const box = within(dialog).getByRole('combobox');
    expect(box).toHaveFocus();
    const names = within(dialog).getAllByRole('option').map((o) => o.textContent);
    expect(names.some((n) => n.startsWith('Grocery products'))).toBe(true);
    // Nothing of the food part, and no page that is not in the menu.
    expect(names.some((n) => n.startsWith('Menu'))).toBe(false);
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(within(dialog).getByRole('status')).toHaveTextContent('No page has this name.');
    key('Enter');
    expect(screen.getByRole('dialog', { name: 'Go to a page' })).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'grocery prod' } });
    key('Enter');
    await waitFor(() => expect(window.location.pathname).toBe('/retail/products'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('arrows mark another page, Esc closes and gives the cursor back, Sign out is in the list', async () => {
    open('/retail/billing');
    const scan = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
    scan.focus();
    key('k', { ctrlKey: true });
    const options = () => within(screen.getByRole('dialog', { name: 'Go to a page' })).getAllByRole('option');
    expect(options()[0]).toHaveAttribute('aria-selected', 'true');
    key('ArrowDown');
    expect(options()[1]).toHaveAttribute('aria-selected', 'true');
    key('ArrowUp');
    key('ArrowUp');
    expect(options().at(-1)).toHaveAttribute('aria-selected', 'true');
    expect(options().at(-1)).toHaveTextContent('Sign out');
    key('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(scan).toHaveFocus());
    expect(auth.value.logout).not.toHaveBeenCalled();
    key('k', { ctrlKey: true });
    fireEvent.change(screen.getByRole('combobox', { name: 'Type a page name' }), { target: { value: 'sign out' } });
    key('Enter');
    expect(auth.value.logout).toHaveBeenCalledTimes(1);
  });

  it('F1 lists the counter keys and the keys of every page', async () => {
    open('/retail/billing');
    await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
    key('F1');
    const help = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(help).toHaveTextContent('On every page');
    expect(help).toHaveTextContent('Ctrl+K');
    expect(help).toHaveTextContent('F2');
    key('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Alt+M goes to the menu; arrows open, move and close it', async () => {
    open('/retail/billing');
    // The counter puts the cursor in its scan box when it has loaded.
    await waitFor(() => expect(screen.getByLabelText('Scan barcode or type code or name')).toHaveFocus(), { timeout: 5000 });
    const group = await screen.findByRole('button', { name: 'Products & stock' }, { timeout: 5000 });
    key('m', { altKey: true });
    expect(document.activeElement.closest('.pos-nav')).not.toBeNull();
    group.focus();
    key('ArrowDown');
    await waitFor(() => expect(document.activeElement).toHaveAttribute('href', '/retail/products'));
    key('ArrowDown');
    expect(document.activeElement.tagName).toBe('A');
    expect(document.activeElement).not.toHaveAttribute('href', '/retail/products');
    key('ArrowUp');
    expect(document.activeElement).toHaveAttribute('href', '/retail/products');
    key('Escape');
    expect(group).toHaveFocus();
    expect(group).toHaveAttribute('aria-expanded', 'false');
    key('ArrowRight');
    expect(document.activeElement).not.toBe(group);
    expect(document.activeElement.closest('.pos-nav')).not.toBeNull();
    key('ArrowLeft');
    expect(group).toHaveFocus();
  });

  it('Alt+N presses the main button of the page; Ctrl+S saves the open window', async () => {
    open('/retail/products');
    await screen.findByRole('button', { name: 'Add product' }, { timeout: 5000 });
    key('n', { altKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Add product' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement.tagName).toBe('INPUT');
    // Ctrl+K does nothing while a window is open (neg); Ctrl+S presses its Save button, which asks for the missing name.
    key('k', { ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: 'Go to a page' })).not.toBeInTheDocument();
    const before = fetch.mock.calls.length;
    key('s', { ctrlKey: true });
    await waitFor(() => expect(within(dialog).getByRole('alert')).toBeInTheDocument());
    expect(fetch.mock.calls.slice(before).filter(([, o]) => o?.method === 'POST')).toHaveLength(0);
  });
});

describe('KEY3 lists and windows', () => {
  it('Go to opened before the menu is there gets the pages when they come', () => {
    render(<I18nProvider initialLang="en"><MemoryRouter><GoTo onClose={() => {}} onOpen={() => {}} onSignOut={() => {}} /></MemoryRouter></I18nProvider>);
    expect(screen.queryByRole('option', { name: /Khata/ })).not.toBeInTheDocument();
    act(() => setNavGroup('t', { label: 'Money', items: [{ to: '/retail/khata', label: 'Khata' }] }));
    expect(screen.getByRole('option', { name: /Khata/ })).toBeInTheDocument();
    act(() => removeNavGroup('t'));
    expect(screen.queryByRole('option', { name: /Khata/ })).not.toBeInTheDocument();
  });

  it('up and down keep to the same button of the next row and skip rows without one', () => {
    render(<main><table><tbody>
      <tr><td><button>Edit 1</button><button>Off 1</button></td></tr>
      <tr><td>Sub title</td></tr>
      <tr><td><button>Edit 2</button><button>Off 2</button></td></tr>
      <tr><td><button>Edit 3</button></td></tr>
    </tbody></table></main>);
    const go = (action) => runPageKey(action, document, document.activeElement);
    screen.getByText('Off 1').focus();
    expect(go('rowDown')).toBe(true);
    expect(screen.getByText('Off 2')).toHaveFocus();
    go('rowDown');
    expect(screen.getByText('Edit 3')).toHaveFocus();
    expect(go('rowDown')).toBe(false);
    expect(screen.getByText('Edit 3')).toHaveFocus();
    go('rowUp');
    go('rowUp');
    expect(screen.getByText('Edit 1')).toHaveFocus();
  });

  it('Ctrl+S never presses a switched off button and stays quiet with two forms and no cursor in one (neg)', () => {
    const one = vi.fn((e) => e.preventDefault());
    const two = vi.fn((e) => e.preventDefault());
    render(<main><form onSubmit={one}><input aria-label="A" /><button disabled>Save</button></form><form onSubmit={two}><input aria-label="B" /><button>Save</button></form></main>);
    runPageKey('save', document, document.body);
    runPageKey('save', document, screen.getByLabelText('A'));
    expect(one).not.toHaveBeenCalled();
    expect(two).not.toHaveBeenCalled();
    runPageKey('save', document, screen.getByLabelText('B'));
    expect(two).toHaveBeenCalledTimes(1);
  });

  it('a window gives the cursor back to the button that opened it', async () => {
    const view = (openNow) => <I18nProvider initialLang="en"><button>Opener</button><FormDialog open={openNow} title="T" submitLabel="Save" onSubmit={() => {}} onCancel={() => {}}><input aria-label="Name" /></FormDialog></I18nProvider>;
    const { rerender } = render(view(false));
    screen.getByText('Opener').focus();
    rerender(view(true));
    expect(screen.getByLabelText('Name')).toHaveFocus();
    rerender(view(false));
    await act(async () => { await new Promise((r) => { setTimeout(r, 5); }); });
    expect(screen.getByText('Opener')).toHaveFocus();
  });
});
