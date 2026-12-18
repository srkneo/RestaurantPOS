// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import TableViewPage from './TableViewPage';
import { NETWORK_RETRIES } from './tableSections';

// TABLE2 (Mahesh, 18 Dec 2026): a short network drop showed "Something went wrong" on Table view; the page now tries
// again by itself, and the live connection starts again and reloads the tiles after a drop.
const live = vi.hoisted(() => ({ starts: 0, failStarts: 0, reconnected: null }));
vi.mock('@microsoft/signalr', () => ({
  HubConnectionBuilder: class {
    withUrl() { return this; }
    withAutomaticReconnect() { return this; }
    build() {
      return {
        on: () => {},
        onreconnected: (fn) => { live.reconnected = fn; },
        start: () => { live.starts += 1; return live.starts <= live.failStarts ? Promise.reject(new Error('Failed to fetch')) : Promise.resolve(); },
        stop: () => Promise.resolve(),
      };
    }
  },
}));
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { email: 'c@pos.local', roles: ['cashier'] } }) }));

const TABLES = [{ id: 1, tableNumber: 'G1', status: 'Free', orderId: null, section: null, amount: null }];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.assign(live, { starts: 0, failStarts: 0, reconnected: null });
});

// answers: 'drop' (network error), a status number, or 'ok'
function mockTables(answers) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url !== '/api/tables') return { ok: false, status: 404, json: async () => ({}) };
    const a = answers[Math.min(calls.length, answers.length - 1)];
    calls.push(a);
    if (a === 'drop') throw new TypeError('Failed to fetch');
    if (a === 'ok') return { ok: true, status: 200, json: async () => TABLES };
    return { ok: false, status: a, json: async () => ({ message: 'Tables are not in your plan.' }) };
  }));
  return calls;
}

const renderPage = () => render(
  <MemoryRouter initialEntries={['/tables']}>
    <I18nProvider initialLang="en"><ToastProvider>
      <Routes><Route path="/tables" element={<TableViewPage />} /></Routes>
    </ToastProvider></I18nProvider>
  </MemoryRouter>,
);
const later = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('TABLE2 Table view after a network drop', () => {
  it('tries again after a drop and shows the tables without an error', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = mockTables(['drop', 'ok']);
    renderPage();
    await later(NETWORK_RETRIES[0] + 100);
    expect(await screen.findByText('G1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(calls).toEqual(['drop', 'ok']);
  });

  it('negative: after three drops it shows Try again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = mockTables(['drop']);
    renderPage();
    await later(NETWORK_RETRIES[0] + 100);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await later(NETWORK_RETRIES[1] + 100);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(calls).toHaveLength(3);
  });

  it('negative: a server answer (500 or 403) is shown at once, with no retry', async () => {
    let calls = mockTables([500]);
    renderPage();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(calls).toHaveLength(1);
    cleanup();
    calls = mockTables([403]);
    renderPage();
    expect(await screen.findByText('Tables are not in your plan.')).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('starts the live connection again after a failed start, and reloads the tiles', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    live.failStarts = 1;
    const calls = mockTables(['ok']);
    renderPage();
    expect(await screen.findByText('G1')).toBeInTheDocument();
    expect(live.starts).toBe(1);
    await later(5100);
    expect(live.starts).toBe(2);
    expect(calls.length).toBeGreaterThanOrEqual(2);
  });

  it('reloads the tiles when the live connection comes back', async () => {
    const calls = mockTables(['ok']);
    renderPage();
    expect(await screen.findByText('G1')).toBeInTheDocument();
    const before = calls.length;
    await act(async () => { live.reconnected(); });
    expect(calls.length).toBe(before + 1);
  });
});
