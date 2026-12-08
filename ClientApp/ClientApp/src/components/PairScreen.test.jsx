// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import PairScreen, { groupCode, mmss, POLL_MS } from './PairScreen';

// KDS1b: the kitchen screen pairing page (no sign-in). Only setInterval/Date are faked so promises still settle.
const T0 = new Date('2026-12-08T10:00:00Z').getTime();

function startBody(code, pairId) {
  return { code, pairId, expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(), now: new Date(Date.now()).toISOString() };
}

function mockApi(polls) {
  const calls = [];
  let starts = 0;
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/kitchen-pair/start') {
      starts += 1;
      const code = starts === 1 ? '483920' : '120034';
      return { ok: true, status: 200, json: async () => startBody(code, `pair-${starts}`) };
    }
    const next = polls.length > 1 ? polls.shift() : polls[0];
    if (next === 'offline') throw new TypeError('Failed to fetch');
    if (next === 'expired') return { ok: false, status: 410, json: async () => ({ code: 'pair-expired' }) };
    return { ok: true, status: 200, json: async () => ({ status: next }) };
  }));
  return calls;
}

const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function renderPage(onPaired = vi.fn()) {
  render(<MemoryRouter><I18nProvider><PairScreen onPaired={onPaired} /></I18nProvider></MemoryRouter>);
  return onPaired;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('PairScreen', () => {
  it('groups the code 3+3 and formats the countdown', () => {
    expect(groupCode('483920')).toBe('483 920');
    expect(mmss(600000)).toBe('10:00');
    expect(mmss(59001)).toBe('01:00');
    expect(mmss(-5)).toBe('00:00');
  });

  it('shows the big grouped code, the help text and a countdown', async () => {
    mockApi(['waiting']);
    renderPage();
    await flush();
    expect(screen.getByTestId('pair-code')).toHaveTextContent('483 920');
    expect(screen.getByText('Pair this screen as a kitchen screen')).toBeInTheDocument();
    expect(screen.getByText(/Admin > Staff > Pair kitchen screen/)).toBeInTheDocument();
    expect(screen.getByText('New code in 10:00')).toBeInTheDocument();
    await flush(1000);
    expect(screen.getByText('New code in 09:59')).toBeInTheDocument();
  });

  it('polls every 3 seconds and goes home when paired', async () => {
    const calls = mockApi(['waiting', 'paired']);
    const onPaired = renderPage();
    await flush();
    await flush(POLL_MS);
    expect(onPaired).not.toHaveBeenCalled();
    await flush(POLL_MS);
    expect(onPaired).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.url === '/api/kitchen-pair/pair-1')).toHaveLength(2);
  });

  it('gets a new code by itself when the old one expired (410)', async () => {
    const calls = mockApi(['expired', 'waiting']);
    renderPage();
    await flush();
    await flush(POLL_MS);
    expect(calls.filter((c) => c.url === '/api/kitchen-pair/start')).toHaveLength(2);
    expect(screen.getByTestId('pair-code')).toHaveTextContent('120 034');
  });

  it('gets a new code when the countdown reaches zero', async () => {
    const calls = mockApi(['waiting']);
    renderPage();
    await flush();
    await flush(10 * 60 * 1000 + POLL_MS);
    expect(calls.filter((c) => c.url === '/api/kitchen-pair/start').length).toBeGreaterThanOrEqual(2);
  });

  it('keeps trying and says it waits for the internet when offline', async () => {
    mockApi(['offline']);
    const onPaired = renderPage();
    await flush();
    await flush(POLL_MS);
    expect(screen.getByText('Waiting for the internet...')).toBeInTheDocument();
    expect(onPaired).not.toHaveBeenCalled();
  });
});
