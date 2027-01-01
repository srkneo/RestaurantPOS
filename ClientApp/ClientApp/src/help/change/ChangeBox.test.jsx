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
const order = { kind: 'order', id: 7, name: '45', table: '5', at: '2026-12-24T08:30:00Z' };
const cancel = {
  state: 'card', kind: 'order-cancel', thing: order, lines: [{ key: 'status', type: 'word', before: 'open', after: 'cancelled' }, { key: 'total', type: 'money', before: '500', after: '0' }],
  also: ['kitchenCancel', 'tableFree', 'stockNotTaken'], needs: ['reason'], options: [], needsPin: false, stamp: 'S1',
};
const made = { id: 3, kind: 'order-cancel', thingKind: 'order', thingId: 7, name: '45', lines: cancel.lines, at: '2026-12-24T08:40:00Z', by: 'Asha', reason: 'Customer left', undone: false, mayUndo: true };
const done = { ...cancel, state: 'done', change: made };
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

describe('HELP4 a change in the Help box', () => {
  it('shows the card, needs a reason and Yes, and gives Undo', async () => {
    answers = { '/card': cancel, '/do': done };
    const input = await open('cancel order 45');
    expect(await screen.findByRole('option', { name: 'Cancel an order: order 45' })).toHaveAttribute('aria-selected', 'true');
    expect(sent()).toEqual([]);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Nothing is changed yet. Is this right?')).toBeInTheDocument();
    expect(sent()).toEqual([['/api/help/change/card', { kind: 'order-cancel', number: '45' }]]);
    expect(screen.getByText('₹500.00')).toBeInTheDocument();
    expect(screen.getByText('The kitchen screen shows that it is cancelled.')).toBeInTheDocument();
    // "No" has the focus: one more Enter does nothing to the order.
    expect(screen.getByRole('button', { name: 'No' })).toHaveFocus();
    expect(yes()).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Customer left' }));
    fireEvent.click(yes());
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(sent()[1]).toEqual(['/api/help/change/do', { kind: 'order-cancel', number: '45', id: 7, thingKind: 'order', stamp: 'S1', reason: 'Customer left', typed: 'cancel order 45' }]);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('No goes back and nothing was sent', async () => {
    answers = { '/card': cancel };
    const input = await open('cancel order 45');
    await screen.findByRole('option', { name: 'Cancel an order: order 45' });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'No' }));
    expect(await screen.findByRole('option', { name: 'Cancel an order: order 45' })).toBeInTheDocument();
    expect(sent().map(([url]) => url)).toEqual(['/api/help/change/card']);
  });

  it('a reason that was typed is on the card, and an own reason can be written', async () => {
    answers = { '/card': cancel, '/do': done };
    await open('cancel order 45 because guests went home');
    fireEvent.click(await screen.findByRole('option', { name: 'Cancel an order: order 45' }));
    expect(await screen.findByRole('textbox', { name: 'Write the reason' })).toHaveValue('guests went home');
    fireEvent.change(screen.getByRole('textbox', { name: 'Write the reason' }), { target: { value: '  ' } });
    expect(yes()).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Write the reason' }), { target: { value: 'Rain' } });
    fireEvent.click(yes());
    await screen.findByText('Done');
    expect(sent()[1][1].reason).toBe('Rain');
  });

  it('shows the card new when something changed in the meantime', async () => {
    answers = { '/card': { ...cancel, needs: [] }, '/do': { ...cancel, needs: [], state: 'changed', stamp: 'S2', lines: [cancel.lines[0], { ...cancel.lines[1], before: '680' }] } };
    await open('cancel order 45');
    fireEvent.click(await screen.findByRole('option', { name: 'Cancel an order: order 45' }));
    await screen.findByText('₹500.00');
    fireEvent.click(yes());
    expect(await screen.findByText(/Nothing was done\. It is like this now/)).toBeInTheDocument();
    expect(screen.getByText('₹680.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No' })).toHaveFocus();
    fireEvent.click(yes());
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2][1].stamp).toBe('S2');
  });

  it('asks which order, and which dish, and never guesses', async () => {
    answers = {
      '/card': (asked) => (asked.line ? { ...cancel, kind: 'order-quantity', needs: [], lines: [{ key: 'quantity', type: 'count', before: '2', after: '3', name: 'Paneer Tikka' }] }
        : asked.id ? { state: 'which', kind: 'order-quantity', thing: order, things: [{ kind: 'line', id: 11, name: '2 x Paneer Tikka', total: 440 }, { kind: 'line', id: 12, name: '1 x Paneer Roll', total: 90 }] }
          : { state: 'which', kind: 'order-quantity', things: [order, { ...order, id: 8, name: '46', table: null }], more: false }),
    };
    await open('change quantity of paneer in order 45 to 3');
    fireEvent.click(await screen.findByRole('option', { name: 'Change a quantity in an order: paneer, order 45' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Order 45/ }));
    fireEvent.click(await screen.findByRole('button', { name: /2 x Paneer Tikka/ }));
    expect(await screen.findByText('Paneer Tikka')).toBeInTheDocument();
    expect(sent().at(-1)[1]).toEqual({ kind: 'order-quantity', number: '45', name: 'paneer', value: 3, id: 7, thingKind: 'order', line: 11 });
    fireEvent.click(screen.getByRole('button', { name: 'Change more in this order' }));
    expect(screen.getByText('/pos?edit=7')).toBeInTheDocument();
  });

  it('asks for the new price when it was not typed', async () => {
    answers = { '/card': { ...cancel, kind: 'price', thing: { kind: 'dish', id: 4, name: 'Paneer Tikka' }, needs: [], also: ['bigStep'], lines: [{ key: 'price', type: 'money', before: '220', after: '2200' }] } };
    await open('change the price of paneer');
    fireEvent.click(await screen.findByRole('option', { name: 'Change a price: paneer' }));
    const box = await screen.findByRole('textbox', { name: 'New price in rupees' });
    expect(sent()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Show the change' })).toBeDisabled();
    fireEvent.change(box, { target: { value: '2,200abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show the change' }));
    expect(await screen.findByText('This is a big step in the price. Look at it once more.')).toBeInTheDocument();
    expect(sent()[0][1]).toEqual({ kind: 'price', name: 'paneer', value: 2200 });
  });

  it('says why not, and what to do instead', async () => {
    answers = { '/card': { state: 'refused', kind: 'order-cancel', thing: order, refusal: { key: 'billed', page: '/orders' } } };
    await open('cancel order 45');
    fireEvent.click(await screen.findByRole('option', { name: 'Cancel an order: order 45' }));
    expect(await screen.findByText(/make the bill void with a reason/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yes, do it' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Orders/ })).toBeInTheDocument();
  });

  it('says it when there is no such order, no permission, or no connection', async () => {
    answers = { '/card': { state: 'missing', kind: 'order-cancel', last: '52' } };
    const input = await open('cancel order 450');
    fireEvent.click(await screen.findByRole('option', { name: 'Cancel an order: order 450' }));
    expect(await screen.findByText(/There is no order with this number on this day/)).toBeInTheDocument();
    answers = { '/card': { state: 'notYours', kind: 'order-cancel' } };
    fireEvent.change(input, { target: { value: 'cancel order 45' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Cancel an order: order 45' }));
    expect(await screen.findByText("Your sign-in can't do this. Ask the owner or a manager.")).toBeInTheDocument();
    answers = {};
    fireEvent.change(input, { target: { value: 'cancel order 46' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Cancel an order: order 46' }));
    expect(await screen.findByText("I can't show this now. Check the connection and try again.")).toBeInTheDocument();
    answers = { '/card': cancel };
    fireEvent.click(screen.getByRole('button', { name: en['common.retry'] }));
    expect(await screen.findByText('Nothing is changed yet. Is this right?')).toBeInTheDocument();
  });

  it('asks a cashier for the manager PIN and shows a wrong one', async () => {
    signedIn.user = { roles: ['cashier'] };
    features = ['retail'];
    const held = { ...cancel, kind: 'held-remove', thing: { kind: 'held', id: 9, name: 'Meena' }, needs: [], needsPin: true, also: ['heldReport'], lines: [{ key: 'hold', type: 'word', before: 'onHold', after: 'takenOff' }] };
    answers = { '/card': held, '/do': (asked) => (asked.pin === '1234' ? { ...held, state: 'done', change: { ...made, kind: 'held-remove' } } : { status: 403, body: { code: 'wrong-pin', message: 'x' } }) };
    await open('remove held bill of Meena');
    fireEvent.click(await screen.findByRole('option', { name: 'Remove a bill on hold: meena' }));
    const pin = await screen.findByLabelText('Manager PIN');
    expect(yes()).toBeDisabled();
    fireEvent.change(pin, { target: { value: '9999' } });
    fireEvent.click(yes());
    expect(await screen.findByRole('alert')).toHaveTextContent('This PIN is not right.');
    expect(pin).toHaveValue('');
    fireEvent.change(pin, { target: { value: '1234' } });
    fireEvent.click(yes());
    expect(await screen.findByText('Done')).toBeInTheDocument();
  });

  it('lists the changes, and Undo asks again and prints the ticket for the kitchen', async () => {
    kot.on = true;
    const back = { ...cancel, lines: [{ key: 'status', type: 'word', before: 'cancelled', after: 'open' }], also: ['kitchenAgain'], needs: ['table'], options: [{ id: '6', name: 'T6' }, { id: '7', name: 'T7' }], stamp: 'U1' };
    answers = { '/': [{ ...made, id: 4, undoOf: 2, mayUndo: false, by: 'Ravi', reason: null }, made], '/3/undo/card': back, '/3/undo': { ...back, state: 'done', change: { ...made, id: 5, undoOf: 3, mayUndo: false } } };
    await open('');
    fireEvent.click(await screen.findByRole('button', { name: 'Changes made here' }));
    expect(await screen.findByText('Undo: Cancel an order: Order 45')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Undo/ })).toHaveLength(1);
    expect(screen.getByText(/Asha · Customer left/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo Cancel an order: Order 45' }));
    expect(await screen.findByText('The old table is taken. Which table now?')).toBeInTheDocument();
    expect(kot.print).not.toHaveBeenCalled();
    expect(yes()).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'T7' }));
    fireEvent.click(yes());
    expect(await screen.findByText('Undone. It is as before.')).toBeInTheDocument();
    expect(sent().at(-1)).toEqual(['/api/help/change/3/undo', { stamp: 'U1', to: '7' }]);
    expect(kot.print).toHaveBeenCalledWith(expect.objectContaining({ kind: 'kot', id: 7 }));
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('typing "undo" opens the list; an empty list says what to type', async () => {
    answers = { '/': [] };
    const input = await open('undo');
    await screen.findByRole('option', { name: 'Changes made here' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText(/Nothing was changed from Help yet/)).toBeInTheDocument();
  });

  it('is not offered to the kitchen, nor for a question about the software', async () => {
    signedIn.user = { roles: ['kitchen'] };
    const input = await open('cancel order 45');
    expect(screen.queryByRole('option', { name: /Cancel an order/ })).not.toBeInTheDocument();
    cleanup();
    signedIn.user = { roles: ['admin'] };
    await open('how do i cancel order 45');
    expect(screen.queryByRole('option', { name: /Cancel an order:/ })).not.toBeInTheDocument();
    cleanup();
    // Known by a ready answer and without a number: the answer comes, no change is offered.
    await open('remove kitchen device');
    expect(screen.queryByRole('option', { name: /Take out/ })).not.toBeInTheDocument();
    expect(input).toBeTruthy();
  });

  it.each([['en', en], ['gu', gu], ['hi', hi]])('has every text of a card in %s', (lang, texts) => {
    const t = (key, values = {}) => {
      expect(texts[key], key).toBeTruthy();
      return texts[key].replace(/\{(\w+)\}/g, (_, name) => values[name] ?? `{${name}}`);
    };
    const server = import.meta.glob(['../../../../../Modules/**/{OrderChanges,DishChanges,RetailChanges,HelpChangeEndpoints}.cs', '../../../../../Shared/HelpChange.cs'], { eager: true, query: '?raw', import: 'default' });
    const code = Object.values(server).join('\n');
    expect(Object.keys(server)).toHaveLength(5);
    const refusals = [...code.matchAll(/ChangePlan\.No\((?:thing|bill), (?:on \? )?"(\w+)"(?: : "(\w+)")?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean);
    expect(refusals.length).toBeGreaterThan(30);
    refusals.forEach((key) => expect(refusalText({ key, text: 'x', amount: 5 }, t)).not.toMatch(/[{}]/));
    ['order-cancel', 'order-move', 'order-quantity', 'price', 'soldout', 'available', 'remove', 'stock', 'held-remove'].forEach((kind) => expect(changeText({ kind, name: 'x', number: '5' }, t)).not.toMatch(/[{}]/));
    ['status', 'total', 'table', 'price', 'menu', 'state', 'counter', 'stock', 'hold', 'name'].forEach((key) => expect(lineText({ key, type: 'text', before: 'a', after: 'b', name: 'kg' }, t).label).not.toMatch(/[{}]/));
    ['open', 'cancelled', 'onMenu', 'offMenu', 'available', 'soldOut', 'on', 'off', 'onHold', 'takenOff'].forEach((word) => t(`helpChange.word.${word}`));
    ['kitchenCancel', 'kitchenAgain', 'kitchenChange', 'tableFree', 'oldTableFree', 'stockNotTaken', 'sameBill', 'openOrdersKeep', 'oldBillsKeep', 'codeTaken', 'bigStep', 'belowCost', 'heldNewPrice', 'sellAgain', 'stockStays', 'stockLedger', 'heldReport', 'newName']
      .forEach((key) => { t(`helpChange.also.${key}`); expect(code).toContain(`"${key}"`); });
  });
});
