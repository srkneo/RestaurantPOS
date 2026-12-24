// @vitest-environment jsdom
import React, { useRef, useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';
import RetailScanBox from './RetailScanBox';
import { counterKey } from './retailKeys';
import { moveRow, stepQuantity } from './retailQuantity';

// KEY4 (23 Dec 2026): how many with the left and right arrows, one key for a whole payment, arrows in the held bills.
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { displayName: 'Ramesh', email: 'r@shop.local', roles: ['cashier'] } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LABEL = 'Scan barcode or type code or name';
const BUTTER = { id: 1, name: 'Amul Butter 100 g', localName: null, shortCode: 'S0068', barcodes: [], mrp: 58, sellingPrice: 55, unit: 'pack' };
const MILK = { id: 2, name: 'Amul Milk 500 ml', localName: null, shortCode: 'S0062', barcodes: [], mrp: 35, sellingPrice: 33, unit: 'piece' };
const PANEER = { id: 3, name: 'Amul Paneer loose', localName: null, shortCode: 'S0070', barcodes: [], mrp: 400, sellingPrice: 380, unit: 'kg' };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: null, phone: null, gstin: null, header: null, footer: null };
const HELD = [{ id: 31, holdName: 'Aunty', lines: 2, total: 81, heldAt: '2026-12-15T05:00:00Z' }, { id: 32, holdName: 'Ramesh', lines: 1, total: 55, heldAt: '2026-12-15T05:10:00Z' }];

describe('the quantity steps', () => {
  it('goes by one for packs and pieces and by a quarter for kg and litre', () => {
    expect([stepQuantity('pack', 1, 1), stepQuantity('piece', 3, -1), stepQuantity('kg', 1, 1), stepQuantity('litre', 1, -1)]).toEqual([2, 2, 1.25, 0.75]);
    // From a weight between two quarters to the next one.
    expect([stepQuantity('kg', 0.3, 1), stepQuantity('kg', 0.3, -1), stepQuantity('pack', 0.5, 1)]).toEqual([0.5, 0.25, 1]);
  });

  it('never goes below one step or above 9999 (negative)', () => {
    expect([stepQuantity('pack', 1, -1), stepQuantity('kg', 0.25, -1), stepQuantity('kg', 0.1, -1), stepQuantity('pack', 9999, 1)]).toEqual([1, 0.25, 0.25, 9999]);
    expect([moveRow(-1, 3, 1), moveRow(0, 3, -1), moveRow(2, 3, 1)]).toEqual([0, 0, 2]);
  });

  it('maps the side arrows and the + and - of the number pad, but not a + or - of a barcode, and leaves a box with text alone (negative)', () => {
    const bill = { hasLines: true, inScan: true, scanEmpty: true };
    expect([counterKey({ key: 'ArrowRight', repeat: true }, bill), counterKey({ key: 'ArrowLeft' }, bill)]).toEqual(['more', 'less']);
    expect([counterKey({ key: '+', code: 'NumpadAdd' }, bill), counterKey({ key: '-', code: 'NumpadSubtract' }, bill)]).toEqual(['more', 'less']);
    expect(counterKey({ key: '+', code: 'Equal' }, bill)).toBeNull();
    expect(counterKey({ key: 'ArrowRight' }, { ...bill, scanEmpty: false })).toBeNull();
    expect(counterKey({ key: 'ArrowRight' }, { ...bill, hasLines: false })).toBeNull();
    expect(counterKey({ key: 'ArrowRight', target: { tagName: 'INPUT' } }, { ...bill, inScan: false })).toBeNull();
  });
});

describe('the quantity in the product list', () => {
  function Counter({ onPick }) {
    const [text, setText] = useState('');
    return <form onSubmit={(e) => e.preventDefault()}><RetailScanBox inputRef={useRef(null)} value={text} onChange={setText} onPick={onPick} /></form>;
  }
  const open = async (text) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => [BUTTER, MILK, PANEER] })));
    const onPick = vi.fn();
    render(<I18nProvider initialLang="en"><Counter onPick={onPick} /></I18nProvider>);
    const box = screen.getByRole('combobox', { name: LABEL });
    fireEvent.change(box, { target: { value: text } });
    await screen.findByRole('listbox');
    return { onPick, box, key: (key, more = {}) => fireEvent.keyDown(box, { key, ...more }) };
  };

  it('changes with the left and right arrows and Enter adds that many', async () => {
    const { onPick, key } = await open('amul');
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('1');
    key('ArrowRight');
    key('ArrowRight');
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('3');
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('₹165.00');
    expect(screen.getByRole('option', { selected: true })).toHaveAttribute('aria-label', 'Amul Butter 100 g · ₹55.00 · 3');
    key('ArrowLeft');
    key('Enter');
    expect(onPick).toHaveBeenCalledWith(BUTTER, 2);
  });

  it('starts again at the typed quantity on another product, and goes by 250 g for a loose one', async () => {
    const { onPick, key } = await open('2*amul');
    key('ArrowRight');
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('3');
    key('ArrowDown');
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('2');
    key('ArrowDown');
    key('ArrowRight');
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('2.25 Kg');
    key('Enter');
    expect(onPick).toHaveBeenCalledWith(PANEER, 2.25);
  });

  it('PICK1 a click on the minus that just came under the mouse adds the product; a later one changes the number', async () => {
    const { onPick } = await open('2*amul');
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    const milk = screen.getByRole('option', { name: /Amul Milk/ });
    fireEvent.mouseMove(milk);
    fireEvent.click(within(milk).getByRole('button', { name: 'One less', hidden: true }));
    expect(onPick).toHaveBeenCalledWith(MILK, 2);
    now.mockRestore();
  });

  it('PICK1 after a moment the minus and plus work with the mouse too (negative)', async () => {
    const { onPick } = await open('amul');
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    const milk = screen.getByRole('option', { name: /Amul Milk/ });
    fireEvent.mouseMove(milk);
    now.mockReturnValue(1_000_500);
    fireEvent.click(within(milk).getByRole('button', { name: 'One more', hidden: true }));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('2');
    now.mockRestore();
  });

  it('has buttons for a finger that do not add the product, stays at one, and leaves Shift and Ctrl with an arrow to the text (negative)', async () => {
    const { onPick, box, key } = await open('amul');
    key('ArrowLeft');
    key('ArrowRight', { shiftKey: true });
    key('ArrowRight', { ctrlKey: true });
    expect(screen.getByTestId('retail-suggest-qty')).toHaveTextContent('1');
    fireEvent.click(within(screen.getByTestId('retail-suggest-qty')).getByTitle('One more'));
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('option', { selected: true }));
    expect(onPick).toHaveBeenCalledWith(BUTTER, 2);
    expect(box).toHaveValue('');
  });
});

describe('the counter keys', () => {
  function mockApi({ held = [] } = {}) {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
      const body = options?.body ? JSON.parse(options.body) : null;
      calls.push({ key, body });
      const routes = {
        'GET /api/retail/discounts': [], 'GET /api/retail/store': STORE, 'GET /api/retail/sales/held': held, 'GET /api/retail/khata/customers': [],
        'GET /api/retail/products/code/BUTTER': BUTTER, 'GET /api/retail/products/code/PANEER': PANEER,
        'POST /api/retail/sales': { id: 50, number: 12, status: 'paid', holdName: null, mrpTotal: 58, gross: 55, discountName: null, discount: 0, roundOff: 0, total: 55, saving: 3, cash: 55, upi: 0, change: 0, paidAt: '2026-12-22T06:30:00Z', lines: [], hsn: [] },
      };
      const answer = routes[key];
      return answer ? { ok: true, status: 200, json: async () => answer } : { ok: false, status: 404, json: async () => ({}) };
    }));
    return calls;
  }
  const show = async () => {
    render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);
    return screen.findByLabelText(LABEL, {}, { timeout: 5000 });
  };
  const add = async (box, code, id) => {
    fireEvent.change(box, { target: { value: code } });
    fireEvent.submit(box.closest('form'));
    return screen.findByTestId(`retail-line-${id}`);
  };

  it('right and left change the marked line without F3, and the last one stays until Delete (negative)', async () => {
    mockApi();
    const box = await show();
    const line = await add(box, 'BUTTER', 1);
    const quantity = within(line).getByLabelText('Quantity of Amul Butter 100 g');
    fireEvent.keyDown(box, { key: 'ArrowRight' });
    fireEvent.keyDown(box, { key: '+', code: 'NumpadAdd' });
    expect(quantity).toHaveValue(3);
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹165.00');
    fireEvent.keyDown(box, { key: 'ArrowLeft' });
    fireEvent.keyDown(box, { key: 'ArrowLeft' });
    expect(quantity).toHaveValue(1);
    fireEvent.keyDown(box, { key: 'ArrowLeft' });
    expect(quantity).toHaveValue(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Amul Butter 100 g: only one is left. Press Delete to take it off the bill.');
    // With text in the scan box the arrows move in the text.
    fireEvent.change(box, { target: { value: '89' } });
    fireEvent.keyDown(box, { key: 'ArrowRight' });
    expect(quantity).toHaveValue(1);
  });

  it.each([['C', { cash: 55, upi: 0 }], ['U', { cash: 0, upi: 55 }]])('Shift+%s in the pay window pays the whole bill and saves it', async (letter, paid) => {
    const calls = mockApi();
    const box = await show();
    await add(box, 'BUTTER', 1);
    // Nothing happens before the window is open (negative).
    fireEvent.keyDown(box, { key: letter, shiftKey: true });
    fireEvent.keyDown(box, { key: 'F2' });
    const cash = await screen.findByLabelText('Cash');
    fireEvent.change(cash, { target: { value: '20' } });
    fireEvent.keyDown(cash, { key: letter });
    const words = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(words, { key: letter, shiftKey: true });
    words.remove();
    expect(calls.some((c) => c.key === 'POST /api/retail/sales')).toBe(false);
    fireEvent.keyDown(cash, { key: letter, shiftKey: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const saved = calls.filter((c) => c.key === 'POST /api/retail/sales');
    expect(saved).toHaveLength(1);
    expect(saved[0].body).toMatchObject(paid);
  });

  it('F8 marks the first held bill, Up and Down go through them', async () => {
    mockApi({ held: HELD });
    const box = await show();
    fireEvent.keyDown(box, { key: 'F8' });
    const first = await screen.findByTestId('retail-held-31');
    const openOf = (row) => within(row).getAllByRole('button')[0];
    await waitFor(() => expect(openOf(first)).toHaveFocus());
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    expect(openOf(screen.getByTestId('retail-held-32'))).toHaveFocus();
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    expect(openOf(screen.getByTestId('retail-held-32'))).toHaveFocus();
    fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' });
    expect(openOf(first)).toHaveFocus();
  });
});
