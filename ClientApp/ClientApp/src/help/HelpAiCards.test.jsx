// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import HelpAiCard from './HelpAiCard';
import HelpAiPcCard from './HelpAiPcCard';

const SETUP = {
  on: false, model: 'google.gemma-3-4b-it', dollarsIn: 0.05, dollarsOut: 0.09, questionsPerDay: 30, dollarsPerMonth: 5, month: { questions: 412, shops: 9, dollars: 0.0123 },
  models: [{ id: 'google.gemma-3-4b-it', name: 'Gemma 3 4B', dollarsIn: 0.05, dollarsOut: 0.09 }, { id: 'google.gemma-3-12b-it', name: 'Gemma 3 12B', dollarsIn: 0.11, dollarsOut: 0.34 }],
};
let sent;
let answer;
beforeEach(() => {
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (init?.method) sent.push([init.method, url, JSON.parse(init.body)]);
    const [status, body] = answer(url, init);
    return { ok: status < 400, status, json: async () => body };
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const show = (element) => render(<I18nProvider initialLang="en"><ToastProvider>{element}</ToastProvider></I18nProvider>);

describe('HELP2 AI helper of the website (platform login)', () => {
  it('is off, shows this month, and is switched on with its limits', async () => {
    answer = (url, init) => [200, init?.method === 'PUT' ? { ...SETUP, ...JSON.parse(init.body) } : SETUP];
    show(<HelpAiCard />);
    const on = await screen.findByRole('switch', { name: 'AI helper is on' });
    expect(on).not.toBeChecked();
    expect(screen.getByTestId('help-ai-month')).toHaveTextContent('This month: 412 questions of 9 shops, $0.01');
    fireEvent.click(on);
    fireEvent.change(screen.getByLabelText('Questions per shop and day'), { target: { value: '50' } });
    // Another model brings its price.
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'google.gemma-3-12b-it' } });
    expect(screen.getByLabelText('Dollars for 1 million tokens in')).toHaveValue(0.11);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual([['PUT', '/api/platform/help/ai', { on: true, model: 'google.gemma-3-12b-it', dollarsIn: 0.11, dollarsOut: 0.34, questionsPerDay: 50, dollarsPerMonth: 5 }]]));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeChecked();
  });

  it('shows a refused limit next to its box', async () => {
    answer = (url, init) => (init?.method ? [400, { errors: { dollarsPerMonth: ['Between 1 and 100 dollars.'] } }] : [200, SETUP]);
    show(<HelpAiCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Between 1 and 100 dollars.')).toBeInTheDocument();
  });

  it('tests it and says what is wrong', async () => {
    let said = { works: true, right: true, seconds: 0.8, problem: null };
    answer = (url) => [200, url.endsWith('/test') ? said : SETUP];
    show(<HelpAiCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Test' }));
    expect(await screen.findByText('It works: right answer after 0.8 s.')).toBeInTheDocument();
    said = { works: true, right: false, seconds: 1.2, problem: null };
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText(/chose the wrong answer/)).toBeInTheDocument();
    said = { works: false, right: false, seconds: 0.1, problem: 'no credentials' };
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('It does not work yet: no credentials')).toBeInTheDocument();
  });
});

describe('HELP2 AI helper on the shop PC (Admin > Licence)', () => {
  const pc = (state, more) => ({ offered: true, state, gigabytes: 1.3, percent: 0, problem: null, ...more });

  it('shows nothing on the website and on a weak PC', async () => {
    answer = () => [200, { offered: false, state: 'off' }];
    show(<HelpAiPcCard />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByText('Help with AI')).not.toBeInTheDocument();
  });

  it('adds it, shows how far the download is, and removes it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let now = pc('off');
    answer = (url, init) => {
      if (init?.method) now = JSON.parse(init.body).wanted ? pc('waiting') : pc('off');
      return [200, now];
    };
    show(<HelpAiPcCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add (about 1.3 GB, needs internet once)' }));
    expect(await screen.findByText('Waiting for the internet. It starts by itself.')).toBeInTheDocument();
    now = pc('loading', { percent: 42 });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByRole('progressbar')).toHaveValue(42);
    now = pc('ready');
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByText('Ready. Press Alt+H and type a question.')).toBeInTheDocument();
    const looks = fetch.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fetch.mock.calls.length).toBe(looks);
    fireEvent.click(screen.getByRole('button', { name: 'Remove from this PC' }));
    expect(await screen.findByRole('button', { name: /^Add / })).toBeInTheDocument();
    expect(sent.map(([, , body]) => body)).toEqual([{ wanted: true, mobileData: false }, { wanted: false, mobileData: false }]);
  });

  it('asks before it uses mobile data', async () => {
    answer = (url, init) => [200, init?.method ? pc('loading') : pc('askData')];
    show(<HelpAiPcCard />);
    expect(await screen.findByText('This PC seems to use mobile data. The download needs about 1.3 GB.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download now anyway' }));
    await waitFor(() => expect(sent[0][2]).toEqual({ wanted: true, mobileData: true }));
  });

  it('says why it failed and tries again', async () => {
    answer = (url, init) => [200, init?.method ? pc('waiting') : pc('failed', { problem: 'disk' })];
    show(<HelpAiPcCard />);
    expect(await screen.findByText('The disk is too full. Free some space, then try again.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Waiting for the internet. It starts by itself.')).toBeInTheDocument();
  });
});
