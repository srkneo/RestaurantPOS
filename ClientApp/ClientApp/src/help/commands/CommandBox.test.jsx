// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { clearAbout } from '../../about/about';
import { CapabilityProvider } from '../../CapabilityContext';
import { I18nProvider } from '../../i18n/I18nContext';
import HelpBox, { openHelp } from '../HelpBox';

const signedIn = { user: { roles: ['admin'] } };
vi.mock('../../AuthContext', () => ({ useAuth: () => signedIn }));

let features;
const asked = () => fetch.mock.calls.filter(([url]) => url.startsWith('/api/help/change') || url.startsWith('/api/help/look')).map(([url, init]) => [url, init?.body ? JSON.parse(init.body) : null]);
const show = async (lang = 'en') => {
  render(<I18nProvider initialLang={lang}><MemoryRouter initialEntries={['/orders']}><CapabilityProvider><HelpBox /></CapabilityProvider></MemoryRouter></I18nProvider>);
  act(() => openHelp());
  await screen.findAllByRole('option');
  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/api/me/capabilities')).toBe(true));
  return screen.getByRole('combobox');
};
const type = (input, value) => fireEvent.change(input, { target: { value } });
const press = (input, key, more = {}) => fireEvent.keyDown(input, { key, ...more });
const commands = () => screen.queryByRole('listbox', { name: 'Commands' });
const names = () => within(commands()).getAllByRole('option').map((o) => o.firstChild.textContent);
const hint = (text) => document.querySelector('.help-hint span:last-child')?.textContent === text;

beforeEach(() => {
  localStorage.clear();
  clearAbout();
  signedIn.user = { roles: ['admin'] };
  features = ['tables', 'kitchen-screen', 'stock', 'tokens', 'expenses'];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url.startsWith('/api/help/change/card')) return { ok: true, status: 200, json: async () => ({ state: 'missing' }) };
    if (url.startsWith('/api/help/look')) return { ok: true, status: 200, json: async () => ({ state: 'none' }) };
    const body = { '/api/me/capabilities': { capabilities: features }, '/api/licence/status': { required: false }, '/api/about': { version: '3.2.8', phone: '+91 98765 43210' } }[url];
    return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('HELP5 commands with the keyboard', () => {
  it('"/", letters, Enter picks; the box shows what to type next, and the card opens as for the sentence', async () => {
    const input = await show();
    type(input, '/');
    expect(names().length).toBeGreaterThan(10);
    expect(input).toHaveAttribute('aria-controls', 'help-commands');
    expect(input).toHaveAttribute('aria-activedescendant', 'help-c-0');
    expect(screen.queryByRole('listbox', { name: 'Questions that match' })).not.toBeInTheDocument();
    expect(screen.queryByText('I have no answer to this yet.')).not.toBeInTheDocument();
    type(input, '/can');
    expect(names()[0]).toBe('cancel order');
    press(input, 'Enter');
    expect(input).toHaveValue('cancel order: ');
    expect(input).toHaveFocus();
    expect(commands()).not.toBeInTheDocument();
    expect(hint('order number, like 45, or table 5')).toBe(true);
    expect(input).toHaveAccessibleDescription('Type next: order number, like 45, or table 5');
    // Nothing is behind it yet: Enter does nothing and nothing is asked.
    press(input, 'Enter');
    expect(asked()).toEqual([]);
    type(input, 'cancel order: 45');
    expect(document.querySelector('.help-hint')).toBeNull();
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Cancel an order: order 45']);
    press(input, 'Enter');
    await waitFor(() => expect(asked()).toHaveLength(1));
    expect(asked()[0]).toEqual(['/api/help/change/card', { kind: 'order-cancel', number: '45' }]);
  });

  it('arrows go round, Tab picks, Esc closes only the list and then Help', async () => {
    const input = await show();
    type(input, '/price');
    expect(names()).toEqual(['price of', 'change price']);
    press(input, 'ArrowDown');
    expect(input).toHaveAttribute('aria-activedescendant', 'help-c-1');
    press(input, 'ArrowDown');
    expect(input).toHaveAttribute('aria-activedescendant', 'help-c-0');
    press(input, 'ArrowUp');
    press(input, 'Tab');
    expect(input).toHaveValue('change price: ');
    type(input, '/');
    press(input, 'Escape');
    expect(commands()).not.toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    press(input, 'Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('the first letters show the commands above, and the answers below keep the arrows and Enter', async () => {
    const input = await show();
    type(input, 'canc');
    expect(names()).toEqual(['cancel order', 'who cancelled order']);
    const answers = within(screen.getByRole('listbox', { name: 'Questions that match' })).getAllByRole('option');
    expect(answers[0]).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', 'help-q-0');
    expect(commands().compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Up from the first answer goes into the commands, Down comes back.
    press(input, 'ArrowUp');
    expect(input).toHaveAttribute('aria-activedescendant', 'help-c-1');
    press(input, 'ArrowDown');
    expect(input).toHaveAttribute('aria-activedescendant', 'help-q-0');
    press(input, 'Escape');
    expect(commands()).not.toBeInTheDocument();
    expect(input).toHaveValue('canc');
    type(input, 'cance');
    expect(commands()).not.toBeInTheDocument();
    const first = screen.getAllByRole('option')[0].textContent;
    press(input, 'Enter');
    expect(await screen.findByRole('heading', { level: 3, name: first })).toBeInTheDocument();
  });

  it('Tab takes the first command for the first letters, and moves on as before when there is none', async () => {
    const input = await show();
    type(input, 'canc');
    expect(press(input, 'Tab')).toBe(false);
    expect(input).toHaveValue('cancel order: ');
    expect(press(input, 'Tab', { shiftKey: true })).toBe(true);
    type(input, 'how do i add staff');
    expect(commands()).not.toBeInTheDocument();
    press(input, 'Tab');
    expect(input).toHaveValue('how do i add staff');
  });

  it('a command that needs nothing more opens at once', async () => {
    const input = await show();
    type(input, '/open');
    press(input, 'Enter');
    await waitFor(() => expect(asked()[0]?.[0]).toMatch(/^\/api\/help\/look\/open/));
    type(input, '/undo');
    press(input, 'Enter');
    await waitFor(() => expect(asked().some(([url]) => url === '/api/help/change')).toBe(true));
  });
});

describe('HELP5 commands with a finger, a language and a role', () => {
  it('a button shows them, a tap picks one and the cursor stays in the box', async () => {
    const input = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Commands: type /' }));
    expect(input).toHaveValue('/');
    const line = within(commands()).getByRole('option', { name: /^sold out/ });
    expect(fireEvent.mouseDown(line)).toBe(false);
    fireEvent.click(line);
    expect(input).toHaveValue('sold out: ');
    expect(input).toHaveFocus();
  });

  it('says how many there are to a screen reader, and that nothing fits', async () => {
    const input = await show();
    type(input, '/price');
    expect(screen.getByText('2 commands. Arrow keys choose, Enter picks.')).toHaveAttribute('role', 'status');
    type(input, '/xyz');
    expect(commands()).not.toBeInTheDocument();
    expect(screen.getByText('No command starts like that. Clear the box and type / to see all.')).toHaveAttribute('role', 'status');
  });

  it('shows them in the language of the screen, and finds them in English letters too', async () => {
    const input = await show('gu');
    type(input, '/order rad');
    const list = screen.getByRole('listbox', { name: 'કમાન્ડ' });
    expect(within(list).getByRole('option')).toHaveTextContent('ઓર્ડર રદ કરો');
    press(input, 'Enter');
    expect(input).toHaveValue('ઓર્ડર રદ કરો: ');
    expect(hint('ઓર્ડર નંબર, જેમ કે 45, કે table 5')).toBe(true);
    type(input, 'ઓર્ડર રદ કરો: 45');
    press(input, 'Enter');
    await waitFor(() => expect(asked()[0]).toEqual(['/api/help/change/card', { kind: 'order-cancel', number: '45' }]));
  });

  it('says again what to type when it does not understand, and never keeps it as a question without an answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    const input = await show();
    type(input, 'cancel order: 45 and 46');
    expect(screen.queryAllByRole('option')).toEqual([]);
    expect(screen.getByText('Type next: order number, like 45, or table 5')).toBeVisible();
    expect(screen.queryByText('I have no answer to this yet.')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(3000));
    press(input, 'Escape');
    expect(fetch.mock.calls.filter(([url]) => url === '/api/help/questions')).toEqual([]);
    vi.useRealTimers();
  });

  it('a waiter is offered no command of the till or the owner; the kitchen screen only looks', async () => {
    signedIn.user = { roles: ['waiter'] };
    const input = await show();
    type(input, '/');
    ['cancel order', 'find bill', 'change price', 'correct payment', 'cash in'].forEach((name) => expect(names()).not.toContain(name));
    expect(names()).toContain('move table');
    type(input, 'change price: tea 20');
    expect(screen.queryByRole('option', { name: /Change a price/ })).not.toBeInTheDocument();
    cleanup();
    signedIn.user = { roles: ['kitchen'] };
    type(await show(), '/');
    expect(names()).not.toContain('undo');
  });

  it('a grocery shop gets its own commands', async () => {
    features = ['retail', 'shifts', 'expenses'];
    const input = await show();
    await waitFor(() => { type(input, ''); type(input, '/'); expect(names()).toContain('bills on hold'); });
    expect(names()).toContain('take back khata payment');
    ['cancel order', 'move table', 'sold out'].forEach((name) => expect(names()).not.toContain(name));
  });
});
