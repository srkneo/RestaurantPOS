// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import BackupBanner from './BackupBanner';

const answer = (body) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => body })));
const renderBanner = () => render(<MemoryRouter><I18nProvider><BackupBanner /></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Backup banner', () => {
  it('asks for the USB disk when no copy was made for days', async () => {
    answer({ available: true, warning: true, result: 'no-disk', lastCopiedAt: '2026-12-20T03:00:00Z' });
    renderBanner();
    expect(await screen.findByText('Backups need attention.')).toBeInTheDocument();
    expect(screen.getByText(/Plug in the backup USB disk/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open backups' })).toHaveAttribute('href', '/admin/licence');
  });

  it.each([[undefined, 2], [1, 2], [2, 3], [7, 8], [30, 31]])('BKEVERY1 names the days that fit the choice (every %s: %i)', async (everyDays, days) => {
    answer({ available: true, warning: true, result: 'no-disk', lastCopiedAt: '2026-11-01T03:00:00Z', everyDays });
    renderBanner();
    expect(await screen.findByText(`Plug in the backup USB disk (POSBACKUP); no copy has been made for more than ${days} days.`)).toBeInTheDocument();
  });

  // BKLATER1: a shop PC of yesterday said "no copy for more than 2 days".
  it('says on a new shop PC that there is no copy yet, not how old it is', async () => {
    answer({ available: true, warning: true, result: 'no-disk', lastCopiedAt: null });
    renderBanner();
    expect(await screen.findByText(/Your bills are only on this PC/)).toBeInTheDocument();
    expect(screen.queryByText(/2 days/)).toBeNull();
  });

  it.each([[null, 7], ['2026-12-20T03:00:00Z', 1]])('goes away with Later and comes back (last copy %s: after %i days)', async (lastCopiedAt, days) => {
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    answer({ available: true, warning: true, result: 'no-disk', lastCopiedAt });
    renderBanner();
    fireEvent.click(await screen.findByRole('button', { name: 'Later' }));
    expect(screen.queryByText('Backups need attention.')).toBeNull();
    cleanup();
    clock.mockReturnValue(start + days * 86400000 - 1000);
    renderBanner();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Backups need attention.')).toBeNull();
    cleanup();
    clock.mockReturnValue(start + days * 86400000 + 1000);
    renderBanner();
    expect(await screen.findByText('Backups need attention.')).toBeInTheDocument();
  });

  it('stays hidden when the backups are fresh, and on the cloud server', async () => {
    answer({ available: true, warning: false, result: 'copied' });
    const { container } = renderBanner();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
    cleanup();
    answer({ available: false, warning: false });
    const second = renderBanner();
    await new Promise((r) => setTimeout(r, 20));
    expect(second.container).toBeEmptyDOMElement();
  });
});
