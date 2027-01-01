// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { clearAbout } from '../../about/about';
import { CapabilityProvider } from '../../CapabilityContext';
import { I18nProvider } from '../../i18n/I18nContext';
import en from '../../i18n/en.json';
import gu from '../../i18n/gu.json';
import hi from '../../i18n/hi.json';
import HelpBox, { openHelp } from '../HelpBox';
import { thingTitle } from '../look/lookData';
import { changeText, lineText, refusalText } from './changeData';

const signedIn = { user: { roles: ['admin'] } };
vi.mock('../../AuthContext', () => ({ useAuth: () => signedIn }));
const kot = vi.hoisted(() => ({ on: false, print: vi.fn(async () => {}) }));
vi.mock('../../print/autoPrint', () => ({ autoPrintAllowed: (kind) => kind === 'kot' && kot.on }));
vi.mock('../../print/directPrint', () => ({ printDocument: kot.print }));

let answers;
let features;
const sent = () => fetch.mock.calls.filter(([url]) => url.startsWith('/api/help/change')).map(([url, init]) => [url, init?.body ? JSON.parse(init.body) : null]);
function Where() { const at = useLocation(); return <output>{at.pathname + at.search}</output>; }
const open = async (text, lang = 'en') => {
  render(<I18nProvider initialLang={lang}><MemoryRouter initialEntries={['/orders']}><CapabilityProvider><HelpBox /><Where /></CapabilityProvider></MemoryRouter></I18nProvider>);
  act(() => openHelp());
  await screen.findAllByRole('option');
  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/api/me/capabilities')).toBe(true));
  const input = screen.getByRole('combobox');
  if (text) fireEvent.change(input, { target: { value: text } });
  return input;
};
const yes = () => screen.getByRole('button', { name: 'Yes, do it' });

beforeEach(() => {
  localStorage.clear();
  clearAbout();
  signedIn.user = { roles: ['admin'] };
  kot.on = false;
  kot.print.mockClear();
  features = ['tables', 'kitchen-screen', 'stock', 'tokens'];
  answers = {};
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (url.startsWith('/api/help/change')) {
      const next = answers[url.replace('/api/help/change', '') || '/'];
      const said = typeof next === 'function' ? next(init?.body ? JSON.parse(init.body) : null) : next;
      return said?.status ? { ok: false, status: said.status, json: async () => said.body } : { ok: Boolean(said), status: said ? 200 : 500, json: async () => said ?? {} };
    }
    const body = { '/api/me/capabilities': { capabilities: features }, '/api/licence/status': { required: false }, '/api/about': { version: '3.2.6' } }[url];
    return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const made = { id: 3, at: '2026-12-24T08:40:00Z', by: 'Asha', undone: false, mayUndo: true };

describe('HELP4 money in the Help box', () => {
  it('Cash was UPI: the card asks for the PIN and gives Undo', async () => {
    signedIn.user = { roles: ['cashier'] };
    const pay = { state: 'card', kind: 'pay-method', thing: { kind: 'bill', id: 12, name: '26-27/120', total: 533 }, lines: [{ key: 'paid', type: 'word', before: 'cash', after: 'upi' }], also: ['sameAmount', 'drawerChanges'], needs: [], options: [], needsPin: true, wayBack: true, stamp: 'P1' };
    answers = { '/card': pay, '/do': { ...pay, state: 'done', change: { ...made, kind: 'pay-method', thingKind: 'bill', thingId: 12, name: '26-27/120', lines: pay.lines } } };
    const input = await open('bill 120 was UPI not cash');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Change Cash or UPI of a bill: bill 120');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Bill 26-27/120')).toBeInTheDocument();
    expect(screen.getByText('Paid by').parentElement).toHaveTextContent('Cash →becomes UPI');
    expect(screen.getByText(en['helpChange.canUndo.pay'])).toBeInTheDocument();
    expect(yes()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(en['approval.pin']), { target: { value: '4321' } });
    fireEvent.click(yes());
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(sent().at(-1)[1]).toMatchObject({ kind: 'pay-method', number: '120', to: 'upi', id: 12, thingKind: 'bill', stamp: 'P1', pin: '4321' });
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('says before Yes that there is no Undo, and offers none afterwards', async () => {
    features = ['tables', 'expenses'];
    const gone = { state: 'card', kind: 'expense-remove', thing: { kind: 'expense', id: 4, name: 'Milk: Amul', total: 500 }, lines: [{ key: 'amount', type: 'money', before: '500', after: '0' }], also: ['bothLines'], needs: ['reason'], options: [], needsPin: false, wayBack: false, stamp: 'E1' };
    answers = { '/card': gone, '/do': { ...gone, state: 'done', change: { ...made, kind: 'expense-remove', thingKind: 'expense', thingId: 4, name: 'Milk: Amul', lines: gone.lines, mayUndo: false } } };
    fireEvent.keyDown(await open('delete the milk expense'), { key: 'Enter' });
    expect(await screen.findByText('Expense: Milk: Amul')).toBeInTheDocument();
    expect(screen.getByText(en['helpChange.noWay.expense-remove'])).toBeInTheDocument();
    expect(yes()).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Entered twice' }));
    fireEvent.click(yes());
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(sent().at(-1)[1]).toMatchObject({ name: 'Milk', reason: 'Entered twice', stamp: 'E1' });
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('cash for the drawer: the reason is typed, and without a shift it says so', async () => {
    features = ['retail'];
    const out = { state: 'card', kind: 'cash-out', thing: { kind: 'drawer', id: 2, name: 'Asha' }, lines: [{ key: 'drawer', type: 'money', before: '1000', after: '800' }], also: ['shiftReport'], needs: ['reason'], options: [], needsPin: false, wayBack: true, stamp: 'C1' };
    answers = { '/card': out };
    fireEvent.keyDown(await open('take 200 out of the drawer for milk'), { key: 'Enter' });
    expect(await screen.findByText('Drawer of Asha')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Write the reason')).toHaveValue('milk');
    expect(yes()).toBeEnabled();
    cleanup();
    answers = { '/card': { state: 'missing', kind: 'cash-in' } };
    fireEvent.keyDown(await open('put 500 in the drawer'), { key: 'Enter' });
    expect(await screen.findByText(en['helpChange.none.drawer'])).toBeInTheDocument();
  });

  it.each([['en', en], ['gu', gu], ['hi', hi]])('has every text of a money card in %s', (lang, texts) => {
    const t = (key, values = {}) => {
      expect(texts[key], key).toBeTruthy();
      return texts[key].replace(/\{(\w+)\}/g, (_, name) => values[name] ?? `{${name}}`);
    };
    const server = import.meta.glob('../../../../../Modules/**/{MoneyChanges,RetailMoneyChanges}.cs', { eager: true, query: '?raw', import: 'default' });
    const code = Object.values(server).join('\n');
    expect(Object.keys(server)).toHaveLength(2);
    const [strings, kinds] = [(part) => [...part.matchAll(/"(\w+)"/g)].map((m) => m[1]), ['pay-method', 'expense', 'expense-remove', 'khata-takeback', 'purchase-cancel', 'cash-in', 'cash-out']];
    const refusals = [...code.matchAll(/ChangePlan\.No\(thing, ([^;]*?)(?:, page|, amount|\))/g)].flatMap((m) => strings(m[1])).filter((key) => key !== 'upi');
    expect(refusals.length).toBeGreaterThan(15);
    refusals.concat('noWayBack').forEach((key) => expect(refusalText({ key, text: 'x', amount: 5 }, t)).not.toMatch(/[{}]/));
    const also = [...code.matchAll(/Also = ([^;]*?)(?:, (?:Before|Lines|Needs)|,\r?\n)/g), ...code.matchAll(/(new\[\] \{ "(?:bothLines|stockGoesOut)[^}]*\})/g)].flatMap((m) => strings(m[1]));
    expect(also).toEqual(expect.arrayContaining(['sameAmount', 'drawerChanges', 'bothLines', 'stockGoesOut', 'costBack', 'billStays', 'shiftReport']));
    also.forEach((key) => t(`helpChange.also.${key}`));
    [...code.matchAll(/ChangeLine\.\w+\("(\w+)"/g)].forEach(([, key]) => expect(lineText({ key, type: 'text', before: 'a', after: 'b' }, t).label).toBeTruthy());
    ['cash', 'upi', 'valid', 'cancelled'].forEach((word) => t(`helpChange.word.${word}`));
    kinds.forEach((kind) => expect(changeText({ kind, name: 'x', number: '5', value: 5, was: 6 }, t)).not.toMatch(/[{}]/));
    ['pay-method', 'expense-remove', 'khata-takeback', 'purchase-cancel'].forEach((kind) => t(`helpChange.noWay.${kind}`));
    ['pay', 'expense', 'cash'].forEach((kind) => t(`helpChange.canUndo.${kind}`));
    ['expense', 'khata-takeback', 'purchase-cancel', 'drawer'].forEach((kind) => t(`helpChange.none.${kind}`));
    ['expense', 'cash-in', 'cash-out'].forEach((kind) => t(`helpChange.ask.${kind}`));
    ['expense', 'khata', 'purchase', 'drawer'].forEach((kind) => expect(thingTitle({ kind, name: 'Milk: x' }, t)).not.toMatch(/[{}]/));
  });
});
