// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import ManualTestsPage from './ManualTestsPage';
import { countOf, deviceName, failedText, fileOf, needsYou, pickTests } from './manualTests';

const test = (id, name) => ({ id, name, steps: `1. Open ${name}.\n2. Press Save.`, expected: 'It is saved.', kind: 'Positive', priority: 'High' });
const CASES = [
  { version: '3.2.4', date: '27 Dec 2026', title: 'Help box', sections: [
    { title: 'Ask a question', before: 'Any shop.', scope: 'both', tests: [test('324-01-01', 'Question'), test('324-01-02', 'Phone')] },
    { title: 'Scan', before: '', scope: 'grocery', tests: [test('324-02-01', 'Barcode')] },
  ] },
  { version: '3.2.3', date: '26 Dec 2026', title: 'Mistakes', sections: [{ title: 'Kitchen', before: '', scope: 'restaurant', tests: [test('323-01-01', 'Ticket')] }] },
];
const got = (id, result, note = null) => ({ id, result, note, by: 'Asha', device: 'Phone, Chrome', version: '3.2.4', at: '2026-12-26T03:00:00Z' });

let results;
let down;
const counts = () => screen.getByTestId('tests-count');
const calls = (method) => fetch.mock.calls.filter(([, init]) => init?.method === method).map(([url, init]) => [url, JSON.parse(init.body)]);

beforeEach(() => {
  results = [got('324-01-02', 'Fail', 'cut off')];
  down = false;
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const ok = (body) => ({ ok: true, json: async () => body });
    if (down) return { ok: false, status: 500, json: async () => ({}) };
    if (url.endsWith('/cases')) return ok(CASES);
    if (url.endsWith('/history')) return ok([got('324-01-02', 'Fail', 'cut off'), { ...got('324-01-02', 'Pass'), at: '2026-12-25T03:00:00Z' }]);
    if (url.endsWith('/import')) { results = [...results, got('323-01-01', 'Pass')]; return ok({ added: 1 }); }
    if (init?.method === 'PUT') { const { result, note } = JSON.parse(init.body); return ok(got(url.split('/').pop(), result, note || null)); }
    return ok({ version: '3.2.4', results });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = async () => {
  render(<I18nProvider><ToastProvider><ManualTestsPage /></ToastProvider></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: 'Manual tests' });
};
const one = (name) => screen.findByRole('article', { name });

describe('TESTS1 the page Manual tests', () => {
  it('shows the newest version first, with what is done', async () => {
    await show();
    expect(counts()).toHaveTextContent('1 of 3 done');
    expect(await one('324-01-02 Phone')).toHaveTextContent('Asha · Phone, Chrome · v3.2.4');
    expect(screen.queryByText(/Ticket/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '' } });
    expect(counts()).toHaveTextContent('1 of 4 done');
  });

  it('TESTS2 opens with the few tests that need a person, and counts only those; All tests shows the rest', async () => {
    CASES[0].sections[0].tests[0].you = true;
    try {
      await show();
      expect(screen.getByLabelText('Show')).toHaveValue('you');
      expect(screen.getAllByRole('article')).toHaveLength(1);
      expect(await one('324-01-01 Question')).toBeInTheDocument();
      expect(counts()).toHaveTextContent('0 of 1 done');
      expect(screen.getByText(/These few tests need a person/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Show'), { target: { value: '' } });
      expect(counts()).toHaveTextContent('1 of 3 done');
      expect(screen.queryByText(/These few tests need a person/)).toBeNull();
      fireEvent.change(screen.getByLabelText('Version'), { target: { value: '3.2.3' } });
      expect(await one('323-01-01 Ticket')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'you' } });
      expect(screen.getByText('Nothing here needs you. The computer has tested this version.')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Version'), { target: { value: '' } });
      expect(screen.getAllByRole('article')).toHaveLength(1);
      expect([needsYou(CASES[0]), needsYou(CASES[1]), needsYou(undefined)]).toEqual([true, false, false]);
    } finally {
      delete CASES[0].sections[0].tests[0].you;
    }
  });

  it('saves a result with one press, and a second press takes it off', async () => {
    await show();
    const card = await one('324-01-01 Question');
    fireEvent.click(within(card).getByRole('button', { name: 'Pass' }));
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Pass' })).toHaveAttribute('aria-pressed', 'true'));
    expect(calls('PUT')).toEqual([['/api/platform/tests/324-01-01', { result: 'Pass', note: '', device: deviceName() }]]);
    expect(counts()).toHaveTextContent('2 of 3 done');
    fireEvent.click(within(card).getByRole('button', { name: 'Pass' }));
    await waitFor(() => expect(counts()).toHaveTextContent('1 of 3 done'));
    expect(calls('PUT')[1][1].result).toBe('');
  });

  it('saves the note when the box is left, once, and keeps the result', async () => {
    await show();
    const box = within(await one('324-01-02 Phone')).getByLabelText('Note: what did you see?');
    expect(box).toHaveValue('cut off');
    fireEvent.blur(box);
    expect(calls('PUT')).toEqual([]);
    fireEvent.change(box, { target: { value: 'cut off on the right' } });
    fireEvent.blur(box);
    await waitFor(() => expect(calls('PUT').map(([, body]) => [body.result, body.note])).toEqual([['Fail', 'cut off on the right']]));
  });

  it('saves the note and the result when a button is pressed right after typing', async () => {
    await show();
    const card = await one('324-01-01 Question');
    const box = within(card).getByLabelText('Note: what did you see?');
    fireEvent.change(box, { target: { value: 'too small' } });
    fireEvent.blur(box);
    fireEvent.click(within(card).getByRole('button', { name: 'Blocked' }));
    await waitFor(() => expect(calls('PUT').map(([, body]) => [body.result, body.note])).toEqual([['', 'too small'], ['Blocked', 'too small']]));
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Blocked' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('says so when a result was not saved, and does not show it as saved', async () => {
    await show();
    const card = await one('324-01-01 Question');
    down = true;
    fireEvent.click(within(card).getByRole('button', { name: 'Pass' }));
    expect(await screen.findByText('Not saved. Check the internet and press it again.')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Pass' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows the results of another device when somebody comes back to the page', async () => {
    await show();
    results = [...results, got('324-02-01', 'Pass')];
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(counts()).toHaveTextContent('2 of 3 done'));
  });

  it('shows only the failed ones, and a test stays there after its new result', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'Fail' } });
    const card = await one('324-01-02 Phone');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.click(within(card).getByRole('button', { name: 'Pass' }));
    await waitFor(() => expect(counts()).toHaveTextContent('Fail 0'));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'nothing like this' } });
    expect(screen.getByText('No test fits.')).toBeInTheDocument();
  });

  it('shows the older results of a test', async () => {
    await show();
    const card = await one('324-01-02 Phone');
    fireEvent.click(within(card).getByRole('button', { name: 'Older results' }));
    await waitFor(() => expect(within(card).getAllByRole('listitem')).toHaveLength(2));
  });

  it('copies the failed tests as text', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Copy failed tests' }));
    await screen.findByText('Copied. Paste it into the chat.');
    expect(writeText.mock.calls[0][0]).toContain('324-01-02 Fail: Ask a question, Phone\nNote: cut off');
  });

  it('brings in the results of the old page, and refuses another file', async () => {
    await show();
    const file = screen.getByLabelText('Bring old results');
    fireEvent.change(file, { target: { files: [new File([JSON.stringify({ results: { '323-01-01': { result: 'Pass', notes: '' } } })], 'r.json')] } });
    expect(await screen.findByText('1 old results added.')).toBeInTheDocument();
    expect(calls('POST')).toEqual([['/api/platform/tests/import', { results: { '323-01-01': { result: 'Pass', notes: '' } } }]]);
    fireEvent.change(file, { target: { files: [new File(['hello'], 'x.json')] } });
    expect(await screen.findByText('This is not a results file of the old test page.')).toBeInTheDocument();
  });

  it('shows an error with a retry when the server does not answer', async () => {
    down = true;
    render(<I18nProvider><ToastProvider><ManualTestsPage /></ToastProvider></I18nProvider>);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    down = false;
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});

describe('TESTS1 what the page counts and picks', () => {
  const have = Object.fromEntries([got('324-01-02', 'Fail', 'cut off'), got('323-01-01', '')].map((r) => [r.id, r]));

  it('picks by version, shop, result and words', () => {
    const ids = (pick) => pickTests(CASES, have, pick).flatMap((r) => r.sections.flatMap((s) => s.tests.map((x) => x.id)));
    expect(ids({})).toEqual(['324-01-01', '324-01-02', '324-02-01', '323-01-01']);
    expect(ids({ version: '3.2.4', shop: 'restaurant' })).toEqual(['324-01-01', '324-01-02']);
    expect(ids({ show: 'none' })).toEqual(['324-01-01', '324-02-01', '323-01-01']);
    expect(ids({ text: ' BARCODE save ' })).toEqual(['324-02-01']);
    expect(ids({ text: 'xyz' })).toEqual([]);
    expect(countOf(CASES[0].sections, have)).toEqual({ Pass: 0, Fail: 1, Blocked: 0, none: 2, all: 3 });
  });

  it('writes nothing for tests without a result', () => {
    expect(failedText(CASES, {})).toBe('');
    expect(Object.keys(fileOf(have).results)).toEqual(['324-01-02']);
  });

  it('names the device', () => {
    expect(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel) AppleWebKit/537 Chrome/140 Mobile Safari/537')).toBe('Phone, Chrome');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537 Chrome/140 Safari/537 Edg/140')).toBe('PC, Edge');
    expect(deviceName('Mozilla/5.0 (Linux; Android 15; SM-X200) AppleWebKit/537 Chrome/140 Safari/537')).toBe('Tablet, Chrome');
    expect(deviceName('something')).toBe('PC');
  });
});
