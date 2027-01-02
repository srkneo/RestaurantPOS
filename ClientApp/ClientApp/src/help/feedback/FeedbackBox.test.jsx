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

const signedIn = { user: { roles: ['cashier'] } };
vi.mock('../../AuthContext', () => ({ useAuth: () => signedIn }));

let answer;
const sent = () => fetch.mock.calls.filter(([url]) => url === '/api/feedback').map(([, init]) => [init.method, JSON.parse(init.body)]);
const show = async (lang = 'en') => {
  render(<I18nProvider initialLang={lang}><MemoryRouter initialEntries={['/orders']}><CapabilityProvider><HelpBox /></CapabilityProvider></MemoryRouter></I18nProvider>);
  act(() => openHelp());
  await screen.findAllByRole('option');
  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/api/me/capabilities')).toBe(true));
  return screen.getByRole('combobox');
};
const tell = async (text) => {
  const input = await show();
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByRole('heading', { level: 3, name: 'Send this to AllInOne POS?' });
  return input;
};
const words = () => screen.getByRole('textbox', { name: 'Your words' });
const yes = () => screen.getByRole('button', { name: 'Yes, send' });
const kind = () => screen.getAllByRole('radio').find((r) => r.checked).value;

beforeEach(() => {
  localStorage.clear();
  clearAbout();
  signedIn.user = { roles: ['cashier'] };
  answer = async () => ({ ok: true, status: 200, json: async () => ({ id: 31, sent: true }) });
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (url === '/api/feedback') return answer(init);
    const body = { '/api/me/capabilities': { capabilities: ['tables', 'stock'] }, '/api/licence/status': { required: false }, '/api/about': { version: '3.2.8' } }[url];
    return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('HELP5 feedback from the Help box', () => {
  it('shows the exact words and the kind, sends only after Yes, and says thank you', async () => {
    await tell('problem: the bill print is too small');
    expect(words()).toHaveValue('the bill print is too small');
    expect(kind()).toBe('problem');
    expect(screen.getByText('Nothing is sent yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No' })).toHaveFocus(); // Enter alone sends nothing
    expect(sent()).toEqual([]);
    fireEvent.click(yes());
    const thanks = await screen.findByRole('heading', { level: 3, name: 'Thank you' });
    await waitFor(() => expect(thanks).toHaveFocus());
    expect(screen.getByText('We have it and will look at it.')).toBeInTheDocument();
    expect(screen.getByText('Number 31')).toBeInTheDocument();
    expect(sent()).toEqual([['POST', { kind: 'problem', text: 'the bill print is too small', page: '/orders' }]]);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the questions' }));
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('No sends nothing and gives the words back', async () => {
    const input = await tell('idea: a dark screen');
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(screen.queryByRole('heading', { name: 'Send this to AllInOne POS?' })).not.toBeInTheDocument();
    expect(input).toHaveValue('idea: a dark screen');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(sent()).toEqual([]);
  });

  it('two presses on Yes are one message', async () => {
    let finish;
    answer = () => new Promise((done) => { finish = () => done({ ok: true, status: 200, json: async () => ({ id: 5, sent: true }) }); });
    await tell('feedback: the new screen is good');
    expect(kind()).toBe('other');
    const button = yes();
    act(() => { button.click(); button.click(); });
    fireEvent.click(screen.getByRole('button', { name: 'Sending…' }));
    expect(sent()).toHaveLength(1);
    await act(async () => finish());
    expect(await screen.findByText('Number 5')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yes, send' })).not.toBeInTheDocument();
    expect(sent()).toHaveLength(1);
  });

  it('a shop PC without internet: it is kept and goes out by itself', async () => {
    answer = async () => ({ ok: true, status: 200, json: async () => ({ id: 8, sent: false }) });
    await tell('I found a problem');
    expect(words()).toHaveValue('I found a problem');
    fireEvent.click(yes());
    expect(await screen.findByText('Kept on this PC. It goes out by itself when there is internet.')).toBeInTheDocument();
  });

  it('not sent: says so, keeps the words, and Yes tries again', async () => {
    const good = answer;
    answer = async () => { throw new TypeError('offline'); };
    await tell('bill print is too small, please repair');
    fireEvent.click(yes());
    expect(await screen.findByRole('alert')).toHaveTextContent('Not sent. Your words are still here: try again.');
    expect(words()).toHaveValue('bill print is too small, please repair');
    answer = async () => ({ ok: false, status: 400, json: async () => ({ errors: { text: ['Write a little more.'] } }) });
    fireEvent.click(yes());
    expect(await screen.findByText('Write a little more.')).toBeInTheDocument();
    answer = async () => ({ ok: false, status: 403, json: async () => ({}) });
    fireEvent.click(yes());
    expect(await screen.findByText(/^This sign-in may not send it/)).toBeInTheDocument();
    answer = async () => ({ ok: false, status: 500, json: async () => ({ title: 'secret detail' }) });
    fireEvent.click(yes());
    expect(await screen.findByText('Not sent. Your words are still here: try again.')).toBeInTheDocument();
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
    answer = good;
    fireEvent.click(yes());
    expect(await screen.findByText('Number 31')).toBeInTheDocument();
  });

  it('no answer for 12 seconds: says that it may have arrived, and sends nothing by itself', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    answer = (init) => new Promise((_, fail) => { init.signal.addEventListener('abort', () => fail(new DOMException('stop', 'AbortError'))); });
    await tell('problem: the page is slow');
    fireEvent.click(yes());
    await act(async () => { vi.advanceTimersByTime(12_100); });
    expect(await screen.findByRole('alert')).toHaveTextContent('It may have arrived already');
    act(() => vi.advanceTimersByTime(60_000));
    expect(sent()).toHaveLength(1);
  });

  it('5 to 1000 letters: too short is refused here, and the box takes no more than 1000', async () => {
    const input = await tell('problem: bad');
    expect(words()).toHaveFocus();
    fireEvent.click(yes());
    expect(await screen.findByRole('alert')).toHaveTextContent('Write at least 5 letters.');
    expect(words()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(words(), { target: { value: '     .   ' } });
    fireEvent.click(yes());
    expect(sent()).toEqual([]);
    expect(words()).toHaveAttribute('maxlength', '1000');
    expect(input).toHaveAttribute('maxlength', '1000');
    fireEvent.change(words(), { target: { value: 'x'.repeat(1000) } });
    expect(screen.getByText('1000 of 1000 letters')).toBeInTheDocument();
    fireEvent.click(yes());
    await waitFor(() => expect(sent()[0][1].text).toHaveLength(1000));
  });

  it('HTML in the words stays text, before and after sending', async () => {
    const bad = '<img src=x onerror=alert(1)> <b>too small</b>';
    await tell(`problem: ${bad}`);
    expect(words()).toHaveValue(bad);
    fireEvent.click(yes());
    await screen.findByText('Number 31');
    expect(screen.getByText(bad)).toBeInTheDocument();
    expect(document.querySelector('.help-panel img, .help-panel b')).toBeNull();
    expect(sent()[0][1].text).toBe(bad);
  });

  it('the kind and the words can be put right before Yes', async () => {
    await tell('I have an idea');
    fireEvent.click(screen.getByRole('radio', { name: 'Other' }));
    fireEvent.change(words(), { target: { value: 'Print two copies' } });
    fireEvent.click(yes());
    await screen.findByText('Number 31');
    expect(sent()).toEqual([['POST', { kind: 'other', text: 'Print two copies', page: '/orders' }]]);
  });

  it('a question without an answer has a button that opens the same card', async () => {
    const input = await show();
    fireEvent.change(input, { target: { value: 'write a poem' } });
    expect(await screen.findByText('I have no answer to this yet.')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Send this to AllInOne POS' }));
    expect(words()).toHaveValue('write a poem');
    expect(kind()).toBe('other');
    expect(sent()).toEqual([]);
  });

  it('behind "problem:" a ready answer that may help stands below', async () => {
    const input = await show();
    fireEvent.change(input, { target: { value: 'problem: bill not printing' } });
    const lines = screen.getAllByRole('option').map((o) => o.textContent);
    expect(lines[0]).toBe('Send to AllInOne POS: Problem');
    expect(lines.length).toBeGreaterThan(1);
  });

  it('what may be a question keeps its answers first, and Enter opens the answer as before', async () => {
    const input = await show();
    fireEvent.change(input, { target: { value: 'there is a problem with the printer' } });
    const lines = screen.getAllByRole('option').map((o) => o.textContent);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)).toBe('Send to AllInOne POS: Problem');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 3, name: lines[0] })).toBeInTheDocument();
  });

  it('a wish and a question that Help knows do not turn into feedback, and the platform login has none', async () => {
    const input = await show();
    ['please cancel order 45', 'how do I report a problem', 'bill not printing'].forEach((value) => {
      fireEvent.change(input, { target: { value } });
      expect(screen.queryByRole('option', { name: /^Send to AllInOne POS/ }), value).not.toBeInTheDocument();
    });
    cleanup();
    signedIn.user = { roles: ['platform'] };
    const mine = await show();
    fireEvent.change(mine, { target: { value: 'I found a problem' } });
    expect(screen.queryByRole('option', { name: /^Send to AllInOne POS/ })).not.toBeInTheDocument();
    fireEvent.change(mine, { target: { value: 'write a poem' } });
    await screen.findByText('I have no answer to this yet.');
    expect(screen.queryByRole('button', { name: 'Send this to AllInOne POS' })).not.toBeInTheDocument();
  });

  it('works in Gujarati and Hindi', async () => {
    for (const [lang, typed, send] of [['gu', 'સમસ્યા: બિલ નાનું છપાય છે', 'હા, મોકલો'], ['hi', 'समस्या: बिल छोटा छपता है', 'हाँ, भेजें']]) {
      const input = await show(lang);
      fireEvent.change(input, { target: { value: typed } });
      fireEvent.keyDown(input, { key: 'Enter' });
      const card = await screen.findByRole('article');
      expect(within(card).getByRole('textbox')).toHaveValue(typed.split(': ')[1]);
      fireEvent.click(within(card).getByRole('button', { name: send }));
      await waitFor(() => expect(sent().at(-1)[1]).toEqual({ kind: 'problem', text: typed.split(': ')[1], page: '/orders' }));
      cleanup();
    }
  });
});
