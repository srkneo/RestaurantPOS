// @vitest-environment jsdom
import React, { useRef, useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailScanBox from './RetailScanBox';
import { moveMark, sortMatches, splitMatch, wantsList } from './retailSuggest';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const P = (id, name, price, extra = {}) => ({ id, name, localName: null, shortCode: null, barcodes: [`S00${id}`], mrp: price, sellingPrice: price, unit: 'piece', ...extra });
const AMUL = [P(1, 'Amul Butter 100 g', 55, { mrp: 58, localName: 'અમૂલ માખણ' }), P(2, 'Amul Butter 500 g', 270), P(3, 'Amul Masti Buttermilk 500 ml', 15), P(4, 'Paneer Amul loose', 380, { unit: 'kg', shortCode: '104', barcodes: [] })];

function stub(answer = (q) => AMUL.filter((p) => p.name.toLowerCase().includes(q)), close = false) {
  const fetcher = vi.fn(async (url) => ({
    ok: true, status: 200, headers: { get: (h) => (close && h === 'X-Search-Close' ? '1' : null) }, json: async () => answer(decodeURIComponent(url.split('q=')[1]).toLowerCase()),
  }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

function Counter({ onPick, onEnter, onPageKey }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  React.useEffect(() => {
    const listen = (e) => onPageKey?.(e.key);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [onPageKey]);
  return <form onSubmit={(e) => { e.preventDefault(); onEnter?.(text); }}><RetailScanBox inputRef={ref} value={text} onChange={setText} onPick={onPick} /></form>;
}

const show = (props = {}) => {
  const onPick = vi.fn();
  render(<I18nProvider initialLang="en"><Counter onPick={onPick} {...props} /></I18nProvider>);
  return { onPick, box: screen.getByRole('combobox', { name: 'Scan barcode or type code or name' }) };
};
const type = (box, value) => fireEvent.change(box, { target: { value } });
const marked = () => screen.getAllByRole('option').findIndex((o) => o.getAttribute('aria-selected') === 'true');

describe('List of products under the scan box', () => {
  it('opens while typing, the arrows mark a product and Enter puts it on the bill', async () => {
    stub();
    const onPageKey = vi.fn();
    const { onPick, box } = show({ onPageKey });
    type(box, 'amul');
    const list = await screen.findByRole('listbox', { name: 'Which product?' });
    // Names that start with the typed text come first.
    expect(within(list).getAllByRole('option').map((o) => o.getAttribute('aria-label'))).toEqual([
      'Amul Butter 100 g · ₹55.00', 'Amul Butter 500 g · ₹270.00', 'Amul Masti Buttermilk 500 ml · ₹15.00', 'Paneer Amul loose · ₹380.00']);
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(marked()).toBe(0);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(marked()).toBe(2);
    expect(box).toHaveAttribute('aria-activedescendant', 'retail-suggest-2');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith(AMUL[1], 1);
    expect(box).toHaveValue('');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    // The counter's own arrow keys never see these presses.
    expect(onPageKey).not.toHaveBeenCalled();
  });

  it('goes round at both ends, takes 2*name and a click, and shows MRP, price, code and the Gujarati name', async () => {
    stub();
    const { onPick, box } = show();
    type(box, '2*amul');
    const list = await screen.findByRole('listbox');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(marked()).toBe(3);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(marked()).toBe(0);
    const first = within(list).getAllByRole('option')[0];
    expect(first).toHaveTextContent('અમૂલ માખણ');
    expect(first).toHaveTextContent('₹58.00');
    expect(first).toHaveTextContent('S001');
    expect(first.querySelector('b')).toHaveTextContent('Amul');
    fireEvent.click(first);
    expect(onPick).toHaveBeenCalledWith(AMUL[0], 2);
  });

  it('Escape closes it until the text changes', async () => {
    stub();
    const { box } = show();
    type(box, 'amul');
    await screen.findByRole('listbox');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    type(box, 'amul b');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
  });

  it('a scanned barcode and a number never ask the server; Enter before the list goes to the counter', async () => {
    const fetcher = stub();
    const onEnter = vi.fn();
    const { onPick, box } = show({ onEnter });
    type(box, '8901234567890');
    await new Promise((r) => { setTimeout(r, 220); });
    expect(fetcher).not.toHaveBeenCalled();
    type(box, 'S0002');
    fireEvent.submit(box.closest('form'));
    expect(onEnter).toHaveBeenCalledWith('S0002');
    expect(onPick).not.toHaveBeenCalled();
  });

  it('drops the answer for older text, and shows nothing without a match or without internet', async () => {
    let first;
    const slow = new Promise((r) => { first = r; });
    vi.stubGlobal('fetch', vi.fn((url) => (url.endsWith('amul') ? slow : Promise.resolve({ ok: true, json: async () => [] }))));
    const { box } = show();
    type(box, 'amul');
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    type(box, 'zzz');
    first({ ok: true, json: async () => AMUL });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    type(box, 'butter');
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('a name that only looks alike is not taken by Enter alone', async () => {
    stub(() => [AMUL[0]], true);
    const { onPick, box } = show();
    type(box, 'amull');
    await screen.findByRole('listbox');
    expect(screen.getByRole('status')).toHaveTextContent('Did you mean one of these?');
    expect(marked()).toBe(-1);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith(AMUL[0], 1);
  });
});

describe('Rules of the list', () => {
  it.each([['amul', true], ['માખણ', true], ['2*am', true], ['a', false], ['2*a', false], ['101', false], ['0.5*101', false], ['8901030865268', false], ['', false]])('%s: %s', (text, yes) => {
    expect(wantsList(text)).toBe(yes);
  });

  it('a typed short code comes first, marks go round, and a match is split for bold', () => {
    const rice = P(9, 'Basmati', 90, { shortCode: 'RICE' });
    expect(sortMatches([P(8, 'Rice flour', 40), rice], 'rice').map((p) => p.id)).toEqual([9, 8]);
    expect([moveMark(-1, 3, 1), moveMark(-1, 3, -1), moveMark(2, 3, 1), moveMark(0, 3, -1), moveMark(0, 0, 1)]).toEqual([0, 2, 0, 2, -1]);
    expect(splitMatch('Amul Butter', 'but')).toEqual(['Amul ', 'But', 'ter']);
    expect(splitMatch('Amul', 'zz')).toEqual(['Amul', '', '']);
  });
});
