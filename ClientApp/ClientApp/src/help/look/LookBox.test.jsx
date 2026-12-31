// @vitest-environment jsdom
import React from 'react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { clearAbout } from '../../about/about';
import { CapabilityProvider } from '../../CapabilityContext';
import { I18nProvider } from '../../i18n/I18nContext';
import en from '../../i18n/en.json';
import gu from '../../i18n/gu.json';
import hi from '../../i18n/hi.json';
import HelpBox, { openHelp } from '../HelpBox';
import { factText, thingDetails, timeText } from './lookData';

const signedIn = { user: { roles: ['admin'] } };
vi.mock('../../AuthContext', () => ({ useAuth: () => signedIn }));
let look;
let ai;
let features;
const looked = () => fetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/help/look'));
function Where() { return <output>{useLocation().pathname}</output>; }
const open = async (question, lang = 'en') => {
  render(<I18nProvider initialLang={lang}><MemoryRouter initialEntries={['/pos']}><CapabilityProvider><HelpBox /><Where /></CapabilityProvider></MemoryRouter></I18nProvider>);
  act(() => openHelp());
  await screen.findAllByRole('option');
  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/api/me/capabilities')).toBe(true));
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: question } });
  return input;
};
const order = { kind: 'order', id: 7, name: '45', table: '5', at: '2026-12-24T08:30:00Z' };

beforeEach(() => {
  localStorage.clear();
  clearAbout();
  signedIn.user = { roles: ['admin'] };
  look = async () => ({ state: 'missing' });
  ai = null;
  features = ['tables', 'kitchen-screen', 'stock', 'tokens'];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (url.startsWith('/api/help/look')) return { ok: true, status: 200, json: async () => look(url) };
    if (url === '/api/help/ai' && ai) return { ok: true, json: async () => (init?.method === 'POST' ? ai(JSON.parse(init.body)) : { on: true, titles: 20 }) };
    const body = { '/api/me/capabilities': { capabilities: features }, '/api/licence/status': { required: false }, '/api/about': { version: '3.2.5' } }[url];
    return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('HELP3 the look-up in the Help box', () => {
  it('answers with Enter: why an order was not taken', async () => {
    look = async () => ({ state: 'found', thing: order, facts: [{ key: 'order.cancelled', topics: 'state why', at: '2026-12-24T08:40:00Z', reason: 'Guest left' }, { key: 'order.cancelledBy', topics: 'who', by: 'Asha' }] });
    const input = await open('why was order 45 not taken?');
    expect(await screen.findByRole('option', { name: 'Look up: order 45' })).toHaveAttribute('aria-selected', 'true');
    // Nothing is asked while typing.
    expect(looked()).toEqual([]);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 3, name: 'Order 45' })).toBeInTheDocument();
    expect(looked()).toEqual(['/api/help/look/order?topic=why&number=45']);
    expect(screen.getByText(/^Cancelled at .*Reason: Guest left$/)).toHaveClass('fw-semibold');
    expect(screen.getByText('Cancelled by Asha.')).toBeInTheDocument();
    expect(screen.getByText('Table 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Orders' }));
    expect(screen.getByText('/orders')).toBeInTheDocument();
  });

  it('asks which one when there is no number, and never picks', async () => {
    look = async (url) => (url.includes('/order/7') ? { state: 'found', thing: order, facts: [{ key: 'order.waiting', topics: 'state', at: order.at }] }
      : url.includes('number=12') ? { state: 'missing', last: '46' } : { state: 'which', things: [order, { ...order, id: 8, name: '46', table: null, who: 'Takeaway' }] });
    const input = await open('who cancelled the order');
    fireEvent.keyDown(input, { key: 'Enter' });
    const choice = await screen.findByRole('group', { name: 'Which one do you mean?' });
    expect(within(choice).getAllByRole('button').map((b) => b.firstChild.textContent)).toEqual(['Order 45', 'Order 46']);
    fireEvent.click(within(choice).getAllByRole('button')[0]);
    expect(await screen.findByText(/Not started yet/)).toBeInTheDocument();
    expect(looked()).toEqual(['/api/help/look/order?topic=who', '/api/help/look/order/7?topic=who']);

    fireEvent.click(screen.getByRole('button', { name: 'Back to the questions' }));
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(await screen.findByLabelText('Number'), { target: { value: '12a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByText('There is no order with this number on this day. The last number is 46.')).toBeInTheDocument();
  });

  it('shows a list, and says so when it is empty', async () => {
    const input = await open('which bills are not paid');
    look = async () => ({ state: 'list', things: [{ kind: 'bill', id: 3, name: 'INV/26-27/000120', table: '5', total: 460 }] });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('button', { name: /Bill INV\/26-27\/000120.*Table 5 · ₹460.00/ })).toBeInTheDocument();
    look = async () => ({ state: 'list', things: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the questions' }));
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Every bill of today is paid.')).toBeInTheDocument();
  });

  it('puts "cancel order 45" below the answer that says how', async () => {
    await open('how do I cancel order 45');
    const options = await screen.findAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(options.at(-1)).toHaveTextContent('Look up: order 45');
  });

  it('does not offer what this person may not see', async () => {
    signedIn.user = { roles: ['waiter'] };
    await open('is bill 120 paid');
    expect(screen.queryByRole('option', { name: /Look up/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'order 45' } });
    expect(await screen.findByRole('option', { name: 'Look up: order 45' })).toBeInTheDocument();
  });

  it('gives a grocery shop its own words and no orders', async () => {
    features = ['retail'];
    await open('order 45');
    expect(screen.queryByRole('option', { name: /Look up/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'which bills are on hold' } });
    expect(await screen.findByRole('option', { name: 'Look up: bills on hold' })).toBeInTheDocument();
  });

  it('says it plainly when it can not be looked up, and tries again', async () => {
    look = async () => { throw new Error('no connection'); };
    const input = await open('order 45');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText(/I can't look this up now/)).toBeInTheDocument();
    look = async () => ({ state: 'notYours' });
    fireEvent.click(screen.getByRole('button', { name: en['common.retry'] }));
    expect(await screen.findByText(/Ask the owner or a manager/)).toBeInTheDocument();
  });

  it('lets the AI helper say only that it is an order or a bill; the number is the typed one', async () => {
    ai = vi.fn(async ({ choices }) => ({ state: choices.some((c) => c.id === 'look-order') ? 'found' : 'none', id: 'look-order' }));
    look = async () => ({ state: 'found', thing: order, facts: [{ key: 'order.ready', topics: 'state', at: order.at }] });
    const input = await open('the people with 45 say nothing came');
    fireEvent.click(await screen.findByRole('button', { name: 'Find the answer' }));
    expect(input).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'Order 45' })).toBeInTheDocument();
    expect(looked()).toEqual(['/api/help/look/order?topic=state&number=45']);
    expect(ai.mock.calls[0][0].choices.length).toBeLessThanOrEqual(26);
  });
});

describe('HELP3 the sentences', () => {
  const REPO = join(process.cwd(), '..', '..', 'Modules');
  const code = readdirSync(REPO).flatMap((m) => readdirSync(join(REPO, m)).filter((f) => /Look\.cs$/.test(f)).map((f) => readFileSync(join(REPO, m, f), 'utf8'))).join('\n');

  it('has a sentence in every language for every fact of the server', () => {
    const keys = new Set([...code.matchAll(/"((?:order|table|bill|sale|price|dish|stock|product)\.[A-Za-z]+|items|lines|pay\.[a-zA-Z]+)"/g)].map((m) => m[1]));
    ['cash', 'upi', 'card', 'waived', 'points', 'advance'].forEach((m) => { keys.add(`pay.${m}`); keys.add(`pay.${m}By`); });
    ['piece', 'kg', 'litre', 'pack'].forEach((u) => keys.add(`price.${u}`));
    expect(keys.size).toBeGreaterThan(55);
    [en, gu, hi].forEach((texts) => expect([...keys].filter((k) => !texts[`helpLook.${k}`])).toEqual([]));
  });

  it('writes the time of today, and the date of another day', () => {
    const now = new Date();
    expect(timeText(now.toISOString(), now)).toMatch(/^\d{1,2}:\d\d/);
    expect(timeText('2026-12-20T08:30:00Z', new Date('2026-12-24T10:00:00Z'))).toMatch(/^20 Dec, /);
    expect(timeText(null)).toBe('');
  });

  it('leaves no empty place in a sentence, and speaks of the kitchen only where there is one', () => {
    const t = (key, vars) => Object.entries(vars ?? {}).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), en[key]);
    expect(factText({ key: 'order.cancelled', at: null, reason: null }, t)).toBe('Cancelled at . Reason: -');
    expect(factText({ key: 'order.waiting', at: null }, t, false)).toMatch(/^Still open/);
    expect(factText({ key: 'stock.left', count: 2.5, text: 'kg' }, t)).toBe('2.5 kg left.');
    expect(thingDetails({ kind: 'order', name: '4', who: 'DineIn', total: 0 }, t)).toBe('Dine-in · ₹0.00');
  });
});
