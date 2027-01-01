// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import FeedbackSettingCard from '../admin/FeedbackSettingCard';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PhoneBackupBanner from './PhoneBackupBanner';
import { phoneHasPage, publicSite } from './where';

const show = (page) => render(<I18nProvider initialLang="en"><ToastProvider><MemoryRouter>{page}</MemoryRouter></ToastProvider></I18nProvider>);
const HINT = /new bills then go to vyompos\.in when there is internet/;
beforeEach(() => vi.stubGlobal('fetch', vi.fn(async (url, init) => ({ ok: true, status: 200, json: async () => (init?.method === 'PUT' ? JSON.parse(init.body) : { enabled: false }) }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('OFFA20c guests on the screens of the offline app', () => {
  it('says before the switch where the bills go, and switches it on', async () => {
    vi.stubGlobal('AioDb', {});
    show(<FeedbackSettingCard />);
    expect(screen.getByText(HINT)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Print a feedback QR on every bill' }));
    expect(await screen.findByText('Feedback QR turned on.')).toBeInTheDocument();
    expect([publicSite(), phoneHasPage('/admin/feedback')]).toEqual(['https://vyompos.in', true]);
  });

  it('an online shop reads nothing of it and keeps its own address (negative)', () => {
    show(<FeedbackSettingCard />);
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    expect(publicSite()).toBe(window.location.origin);
  });

  it('a low rating is told on every page', async () => {
    show(<PhoneBackupBanner />);
    act(() => { window.dispatchEvent(new CustomEvent('phone-rating', { detail: { rating: 1, label: 'Table 4', number: 'INV/26-27/000012' } })); });
    expect(await screen.findByText('Low rating: 1 star(s) for Table 4 (bill INV/26-27/000012). Please check on the guest.')).toBeInTheDocument();
  });
});
