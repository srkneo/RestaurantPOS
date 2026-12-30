// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { backupWarning } from './files.js';
import HaveShop from './HaveShop.jsx';
import PhoneBackupBanner from './PhoneBackupBanner.jsx';
import PhoneDataPage from './PhoneDataPage.jsx';
import PhoneGate from './PhoneGate.jsx';
import { adminMenuItems } from '../ui/adminMenu.js';

const DAY = 86400000;
let info;
let needs;
let sent;
beforeEach(() => {
  info = { place: null, lastAt: 0, lastError: null };
  needs = { moved: false, bills: 5, setUpAt: new Date(Date.now() - 4 * DAY).toISOString() };
  sent = [];
  window.AioFiles = { info: () => JSON.stringify(info), takeOver: vi.fn(() => ''), ...Object.fromEntries(['choosePlace', 'backupNow', 'saveFile', 'sendFile', 'pickFile'].map((n) => [n, vi.fn()])) };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => { if (init) sent.push([init.method, url]); return { ok: true, json: async () => (url === '/api/phone' ? { setUp: false, locked: false } : needs) }; }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.AioFiles; delete window.AioDb; localStorage.clear(); });

const show = (element, at = '/pos') => render(<MemoryRouter initialEntries={[at]}><I18nProvider>{element}</I18nProvider></MemoryRouter>);
const press = (name, i = 0) => fireEvent.click(screen.getAllByRole('button', { name })[i]);
const android = (detail) => act(async () => { window.dispatchEvent(new CustomEvent('phone-files', { detail })); });

describe('backup by itself', () => {
  it('is chosen once and then shows the place and the time', async () => {
    show(<PhoneDataPage />);
    expect(await screen.findByText('No backup yet')).toBeInTheDocument();
    press('Choose Google Drive');
    expect(window.AioFiles.choosePlace).toHaveBeenCalledOnce();
    info = { place: 'Google Drive', lastAt: Date.now(), lastError: null };
    await android({ type: 'backup' });
    expect(screen.getByText('Place: Google Drive')).toBeInTheDocument();
    expect(screen.getByText(/Last backup:/)).toBeInTheDocument();
    press('Back up now');
    expect(window.AioFiles.backupNow).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeDisabled();
    await android({ type: 'error', what: 'backup', code: 'placeGone' });
    expect(screen.getByRole('alert')).toHaveTextContent('Choose it again');
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  });

  it('says that a folder of the same phone does not help when the phone is lost', async () => {
    info = { place: 'phone', lastAt: Date.now(), lastError: null };
    show(<PhoneDataPage />);
    expect(await screen.findByText(/this backup is lost too/)).toBeInTheDocument();
  });

  it.each([
    [{ place: null, lastAt: 0 }, { bills: 0 }, null], [{ place: null, lastAt: 0 }, { bills: 1, days: 1 }, null], [{ place: null, lastAt: 0 }, { bills: 20, days: 1 }, 'warnNever'],
    [{ place: null, lastAt: 0 }, { bills: 1, days: 4 }, 'warnNever'], [{ place: 'Google Drive', ago: 2 }, { bills: 9 }, null], [{ place: 'Google Drive', ago: 3 }, { bills: 9 }, 'warnOld'],
    [{ place: 'Google Drive', ago: 9 }, { bills: 9, moved: true }, null],
  ])('%j %j warns: %s', (at, { bills, days = 9, moved = false }, word) => {
    const now = Date.now();
    expect(backupWarning({ ...at, lastAt: at.ago ? now - at.ago * DAY : 0 }, { bills, moved, setUpAt: new Date(now - days * DAY).toISOString() }, now)?.word ?? null).toBe(word);
  });

  it('the line on top can wait a day when no place was chosen, but not when the backup has stopped', async () => {
    show(<PhoneBackupBanner />);
    expect(await screen.findByRole('status')).toHaveTextContent('only on this phone');
    press('Later');
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    info = { place: 'Google Drive', lastAt: Date.now() - 5 * DAY, lastError: null };
    show(<PhoneBackupBanner />);
    expect(await screen.findByRole('status')).toHaveTextContent('No backup for 5 days');
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    cleanup();
    needs.moved = true;
    show(<PhoneBackupBanner />);
    expect(await screen.findByRole('status')).toHaveTextContent('moved to another phone');
  });
});

describe('move to a new phone', () => {
  it('asks first, and stops here only when the file is really made', async () => {
    show(<PhoneDataPage />);
    await screen.findByText('No backup yet');
    press('Send the file (WhatsApp, mail ...)', 1);
    expect(window.AioFiles.sendFile).not.toHaveBeenCalled();
    press('Make the file and stop here');
    expect(window.AioFiles.sendFile).toHaveBeenCalledWith('move');
    await android({ type: 'error', what: 'send', code: 'noSpace' });
    expect(sent).toEqual([]);
    await android({ type: 'sent', kind: 'move' });
    expect(sent).toEqual([['POST', '/api/phone/moved']]);
    expect(await screen.findByText(/New bills are made there/)).toBeInTheDocument();
    press('Sell on this phone again');
    press('Sell on this phone again', 1);
    await screen.findByText('No backup yet');
    expect(sent[1]).toEqual(['DELETE', '/api/phone/moved']);
  });

  it('switches the fingerprint off and on, and shows it only on a phone that has one saved', async () => {
    const { unmount } = show(<PhoneDataPage />);
    await screen.findByText('No backup yet');
    expect(screen.queryByRole('switch')).toBeNull();
    unmount();
    window.AioPhone = { fingerReady: () => true };
    show(<PhoneDataPage />);
    const box = await screen.findByRole('switch', { name: 'Fingerprint opens the app' });
    expect(box).toBeChecked();
    fireEvent.click(box);
    await vi.waitFor(() => expect(box).not.toBeChecked());
    expect(sent).toEqual([['PUT', '/api/phone/finger']]);
    delete window.AioPhone;
  });

  it('a copy does not stop the shop', async () => {
    show(<PhoneDataPage />);
    await screen.findByText('No backup yet');
    press('Save the file (Google Drive, memory card ...)');
    expect(window.AioFiles.saveFile).toHaveBeenCalledWith('backup');
    await android({ type: 'saved', kind: 'backup' });
    expect(sent).toEqual([]);
  });
});

describe('on the new phone', () => {
  it('shows what is in the file before it takes the shop over', async () => {
    const reload = vi.fn();
    show(<HaveShop onBack={() => {}} reload={reload} />);
    press('Choose the file');
    expect(window.AioFiles.pickFile).toHaveBeenCalledOnce();
    await android({ type: 'error', what: 'pick', code: 'notOurs' });
    expect(screen.getByRole('alert')).toHaveTextContent('not a file of AllInOne POS Offline');
    await android({ type: 'picked', about: { shop: 'Asha Tea', items: 6, bills: 120, lastBill: 'INV/26-27/000120', lastBillAt: '2026-12-28T10:00:00Z', kind: 'backup', madeAt: '2026-12-28T11:00:00Z' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Asha Tea')).toBeInTheDocument();
    expect(screen.getByText('6 items, 120 bills')).toBeInTheDocument();
    expect(screen.getByText(/Last bill: INV\/26-27\/000120/)).toBeInTheDocument();
    expect(screen.getByText(/New bills get a new letter/)).toBeInTheDocument();
    window.AioFiles.takeOver.mockReturnValueOnce('hasBills');
    press('Yes, go on with this shop');
    expect(screen.getByRole('alert')).toHaveTextContent('already has bills of its own');
    expect(reload).not.toHaveBeenCalled();
    press('Yes, go on with this shop');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('is offered in the set-up, with a way back', async () => {
    render(<PhoneGate><p>The POS</p></PhoneGate>);
    fireEvent.click(await screen.findByRole('button', { name: /I already have my shop/ }));
    expect(screen.getByRole('button', { name: 'Choose the file' })).toBeInTheDocument();
    press('Back');
    expect(screen.getByText('Your POS on this phone')).toBeInTheDocument();
  });

  it('has its page in the Admin menu of the offline app only', () => {
    const paths = () => adminMenuItems(['admin'], (k) => k, false).map((i) => i.to);
    expect(paths()).not.toContain('/phone/data');
    window.AioDb = {};
    expect(paths()).toContain('/phone/data');
  });
});
