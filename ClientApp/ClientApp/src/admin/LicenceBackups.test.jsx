// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import LicencePage from './LicencePage';

const active = {
  state: 'Active', locked: false, required: true, customer: 'Anand Restaurant', plan: 'yearly',
  paidUntil: '2027-11-17T08:00:00Z', leaseUntil: '2026-11-24T08:00:00Z', message: 'Licence active.'
};
const backups = (changes = {}) => ({
  available: true, checkedAt: '2026-11-19T21:30:00Z', backupAt: '2026-11-19T21:30:00Z', lastCopiedAt: '2026-11-19T21:30:00Z',
  target: 'USB disk', result: 'copied', message: 'Copied pos-20261120-030000.dump to the USB disk.', warning: false, requested: false, ...changes
});

function mockApi(backupAnswer) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET';
    calls.push({ url, method });
    if (url === '/api/licence/backups') return { ok: true, status: 200, json: async () => backupAnswer };
    if (url === '/api/licence/backups/run') return { ok: true, status: 200, json: async () => ({ ...backupAnswer, requested: true }) };
    if (url === '/api/licence/updates') return { ok: true, status: 200, json: async () => ({ available: false }) };
    return { ok: true, status: 200, json: async () => active };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><LicencePage /></ToastProvider></I18nProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Licence page, backups', () => {
  // BKBAR1: the server answers with what `now` holds.
  const mockSteps = (first) => {
    const server = { now: first };
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/licence/backups/run') server.now = { ...server.now, requested: server.takes ?? true };
      const body = url.startsWith('/api/licence/backups') ? server.now : url === '/api/licence/updates' ? { available: false } : active;
      return { ok: true, status: 200, json: async () => body };
    }));
    return server;
  };
  const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const press = async () => { fireEvent.click(screen.getByRole('button', { name: 'Back up now' })); await wait(10); };

  it.each([
    ['copied', '', 'The backup is ready and copied.'],
    ['no-disk', 'No backup disk found.', 'The backup is ready on this PC. There is no copy on a USB disk yet.'],
    ['failed', 'The backup failed. Contact support.', 'The backup failed. Contact support.'],
  ])('shows a moving bar until the backup is done: %s', async (result, message, said) => {
    vi.useFakeTimers();
    const server = mockSteps(backups());
    renderPage();
    await wait(10);
    expect(screen.queryByRole('progressbar')).toBeNull();
    await press();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeDisabled();
    await wait(4100);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    const again = vi.fn();
    window.addEventListener('backups-changed', again);
    server.now = backups({ checkedAt: '2026-11-20T05:00:00Z', backupAt: '2026-11-20T05:00:00Z', result, message });
    await wait(2100);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getAllByText(said)).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeEnabled();
    expect(again).toHaveBeenCalledTimes(1);
    window.removeEventListener('backups-changed', again);
    const calls = fetch.mock.calls.length;
    await wait(10000);
    expect(fetch.mock.calls).toHaveLength(calls);
  });

  it('waits for the new time when the server does not say that it is running, but not for ever', async () => {
    vi.useFakeTimers();
    const server = mockSteps(backups());
    server.takes = false;
    renderPage();
    await wait(10);
    await press();
    await wait(60000);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await wait(5 * 60000);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('The backup is ready and copied.')).toBeNull();
  });

  it('shows the bar of a backup that runs already', async () => {
    mockApi(backups({ requested: true }));
    renderPage();
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
  });

  it('warns when no copy was made for days', async () => {
    mockApi(backups({ warning: true, result: 'no-disk', lastCopiedAt: '2026-11-10T21:30:00Z', message: 'No backup disk found. Plug in the USB disk named POSBACKUP.' }));
    renderPage();
    expect(await screen.findByText('The last copy off this PC is too old. Plug in the backup USB disk, then press Back up now.')).toBeInTheDocument();
  });

  // BKEVERY1
  it('lets the admin choose how often a backup is made', async () => {
    const calls = [];
    let now = backups({ everyDays: 1 });
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      if (url === '/api/licence/backups/every') { calls.push([options.method, JSON.parse(options.body)]); now = backups({ everyDays: 7 }); }
      const body = url.startsWith('/api/licence/backups') ? now : url === '/api/licence/updates' ? { available: false } : active;
      return { ok: true, status: 200, json: async () => body };
    }));
    renderPage();
    const list = await screen.findByLabelText('Make a backup');
    expect(list).toHaveDisplayValue('Every day');
    expect([...list.options].map((o) => o.textContent)).toEqual(['Every day', 'Every 2 days', 'Every week', 'Every month']);
    fireEvent.change(list, { target: { value: '7' } });
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(calls).toEqual([['PUT', { days: 7 }]]);
    expect(list).toHaveDisplayValue('Every week');
    expect(screen.getByText(/all bills since the last backup are lost/)).toHaveClass('text-danger');
  });

  // CLOUDBK1
  it('copies to the own Google Drive and shows when it is there', async () => {
    vi.useFakeTimers();
    const calls = [];
    let now = backups({ everyDays: 1, cloud: 'none', cloudState: null });
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      if (url === '/api/licence/backups/cloud') { calls.push([options.method, JSON.parse(options.body)]); now = { ...now, cloud: 'google', cloudState: 'waiting' }; }
      const body = url.startsWith('/api/licence/backups') ? now : url === '/api/licence/updates' ? { available: false } : active;
      return { ok: true, status: 200, json: async () => body };
    }));
    renderPage();
    await wait(10);
    const list = screen.getByLabelText('Copy also to');
    expect([...list.options].map((o) => o.textContent)).toEqual(['No, only the USB disk', 'OneDrive', 'Google Drive']);
    fireEvent.change(list, { target: { value: 'google' } });
    await wait(10);
    expect(calls).toEqual([['PUT', { place: 'google' }]]);
    expect(screen.getByText(/^Waiting: the copy is made within a minute/)).toBeInTheDocument();
    expect(screen.getByText(/do not share the folder/)).toBeInTheDocument();
    now = { ...now, cloudState: 'copied', cloudCopiedAt: '2026-11-20T05:00:00Z' };
    await wait(10000);
    expect(screen.getByText(/^Copied to the Google Drive folder: .*2026/)).toBeInTheDocument();
  });

  it.each([
    ['not-found', /^OneDrive was not found on the shop PC/],
    ['failed', /^The copy to OneDrive did not work/],
  ])('says in red why there is no copy in the cloud: %s (neg)', async (cloudState, text) => {
    mockApi(backups({ everyDays: 1, cloud: 'onedrive', cloudState, message: null }));
    renderPage();
    expect(await screen.findByText(text)).toHaveClass('text-danger');
  });

  it('keeps the old choice when it could not be saved (neg)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/licence/backups/every') return { ok: false, status: 400, json: async () => ({ message: 'Choose every day, every 2 days, every week or every month.' }) };
      const body = url === '/api/licence/backups' ? backups({ everyDays: 2 }) : url === '/api/licence/updates' ? { available: false } : active;
      return { ok: true, status: 200, json: async () => body };
    }));
    renderPage();
    const list = await screen.findByLabelText('Make a backup');
    fireEvent.change(list, { target: { value: '30' } });
    expect(await screen.findByText(/Choose every day/)).toBeInTheDocument();
    expect(list).toHaveDisplayValue('Every 2 days');
  });

  it('has no list on a shop PC with Docker (neg)', async () => {
    mockApi(backups());
    renderPage();
    expect(await screen.findByRole('button', { name: 'Back up now' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Make a backup')).toBeNull();
  });

  it('shows nothing about backups on the cloud server', async () => {
    mockApi({ available: false });
    renderPage();
    expect(await screen.findByText('Anand Restaurant')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back up now' })).not.toBeInTheDocument();
  });
});
