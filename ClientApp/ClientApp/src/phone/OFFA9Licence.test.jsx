// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PhoneBackupBanner from './PhoneBackupBanner.jsx';
import PhoneLicencePage from './PhoneLicencePage.jsx';

const OFFERS = [{ plan: 'monthly', amount: 100, link: 'upi://pay?am=100.00&tn=PH7%20monthly' }, { plan: 'yearly', amount: 1000, link: 'upi://pay?am=1000.00&tn=PH7%20yearly' }];
const TRIAL = { state: 'trial', plan: 'trial', locked: false, daysLeft: 12, lockDays: null, paidUntil: '2027-01-10T06:00:00Z', offers: OFFERS, waiting: null, rejected: false, checkedAt: null, refusal: null };

describe('OFFA9 the licence in the offline app', () => {
  let now; let asked; let answer;
  beforeEach(() => {
    [now, asked, answer] = [TRIAL, [], null];
    window.AioFiles = { info: () => '{}' };
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      if (init?.method === 'POST') { asked.push([url, JSON.parse(init.body)]); const [status, body] = answer; if (status === 200) now = body; return new Response(JSON.stringify(body), { status }); }
      return new Response(JSON.stringify(url === '/api/phone/licence' ? now : { moved: false, bills: 0, setUpAt: null }));
    }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.AioFiles; delete window.AioPhone; });
  const show = (page, lang = 'en') => render(<I18nProvider initialLang={lang}><ToastProvider><MemoryRouter initialEntries={['/pos']}>{page}</MemoryRouter></ToastProvider></I18nProvider>);
  const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

  it('shows the days left and both prices; the year is paid with the UPI app on this phone and one button', async () => {
    show(<PhoneLicencePage />);
    expect(await screen.findByText('Free trial: 12 days left')).toBeInTheDocument();
    expect(screen.queryByText(/Pay with a UPI app/)).toBeNull();
    press(/₹1,000 for 1 year You save ₹200/);
    expect(screen.getByRole('link', { name: 'Open the UPI app on this phone' })).toHaveAttribute('href', OFFERS[1].link);
    expect(screen.getByAltText('UPI ₹1,000')).toBeInTheDocument();
    answer = [200, { ...TRIAL, state: 'active', plan: 'yearly', paidUntil: '2028-01-10T06:00:00Z', waiting: { amount: 1000 } }];
    press('I have paid ₹1,000');
    expect(await screen.findByText('Thank you! Paid until 10 Jan 2028.')).toBeInTheDocument();
    expect(asked).toEqual([['/api/phone/licence/claim', { plan: 'yearly' }]]);
    await waitFor(() => expect(screen.queryByRole('button', { name: /for 1 year/ })).toBeNull());
    expect(screen.getByText(/We check your payment of ₹1,000/)).toBeInTheDocument();
  });

  it('without internet the reason stands there and nothing is lost (negative)', async () => {
    now = { ...TRIAL, offers: [] };
    show(<PhoneLicencePage />);
    expect(await screen.findByText(/prices come from the internet/)).toBeInTheDocument();
    answer = [503, { message: 'This needs internet.' }];
    press('Check now');
    expect(await screen.findByRole('alert')).toHaveTextContent('This needs internet.');
  });

  it('an app from the Play Store shows no price and no other way to pay', async () => {
    window.AioPhone = { about: () => '{"play":true}' };
    now = { ...TRIAL, offers: [] };
    show(<PhoneLicencePage />);
    expect(await screen.findByText(/contact us/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/₹|UPI|prices/);
  });

  it.each([['trial', {}, null], ['active', {}, null], ['ending', { daysLeft: 3 }, /3 days left/], ['grace', { lockDays: 6 }, /New orders stop in 6 days/], ['check', { lockDays: 4 }, /Turn on the internet once/], ['refused', { refusal: 'This licence is now used on another phone.', lockDays: 2 }, /another phone\. New orders stop in 2 days/]])('the line above the pages in state %s', async (state, more, words) => {
    now = { ...TRIAL, state, ...more };
    show(<PhoneBackupBanner />);
    if (words) expect(await screen.findByText(words)).toBeInTheDocument();
    else { await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/phone/licence')); expect(document.querySelector('.alert')).toBeNull(); }
  });

  it('when new orders stop the staff see it too, the button is only for the owner', async () => {
    now = { ...TRIAL, state: 'ended', locked: true, lockDays: 0 };
    show(<PhoneBackupBanner owner={false} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('New orders are stopped');
    expect(screen.queryByRole('link')).toBeNull();
    cleanup();
    show(<PhoneBackupBanner />);
    expect(await screen.findByRole('link', { name: 'Open Licence' })).toHaveAttribute('href', '/phone/licence');
  });
});
