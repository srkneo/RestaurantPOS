// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PlayPaymentCard from './PlayPaymentCard';

const OFF = { on: false, package: 'in.vyompos.offline', product: 'offline_pos', monthly: 'monthly', yearly: 'yearly', account: null, monthPrice: 120, yearPrice: 1000, problem: null, problemAt: null, paying: 0 };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

describe('OFFA9b payment with Google Play, for the platform owner', () => {
  let setup; let asked; let answer;
  beforeEach(() => {
    [setup, asked, answer] = [OFF, [], null];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      if (!init?.method) return json(setup);
      asked.push([init.method, url, init.body ? JSON.parse(init.body) : null]);
      return answer();
    }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const show = () => render(<I18nProvider><ToastProvider><PlayPaymentCard /></ToastProvider></I18nProvider>);
  const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

  it('the names are filled in; the owner pastes the key, saves, tests and switches it on; the key leaves the page', async () => {
    show();
    expect(await screen.findByText('Google Play is off')).toBeInTheDocument();
    expect(screen.getByLabelText('Package name of the app')).toHaveValue('in.vyompos.offline');
    expect(screen.getByRole('button', { name: 'Test' })).toBeDisabled();
    const key = screen.getByLabelText('Key of the service account (the whole JSON file)');
    fireEvent.change(key, { target: { value: ' {"type":"service_account"} ' } });
    fireEvent.change(screen.getByLabelText('1 year (₹)'), { target: { value: '1200' } });
    answer = () => json({ ...OFF, account: 'pos@play', yearPrice: 1200 });
    press('Save');
    expect(await screen.findByText('Saved for pos@play. Paste only a new key here.')).toBeInTheDocument();
    expect(key).toHaveValue('');
    expect(asked[0]).toEqual(['PUT', '/api/platform/play-billing', { on: false, package: 'in.vyompos.offline', product: 'offline_pos', monthly: 'monthly', yearly: 'yearly', monthPrice: 120, yearPrice: 1200, key: '{"type":"service_account"}' }]);

    answer = () => json({ ok: false, message: 'Google answers, but this base plan is missing or not active: yearly.', plans: [{ id: 'monthly', active: true, price: 120 }, { id: 'yearly', active: false, price: null }] });
    press('Test');
    expect((await screen.findByText(/Google answers, but/)).textContent).toBe('Google answers, but this base plan is missing or not active: yearly.monthly: active, ₹120yearly: not active');

    answer = () => json({ ...OFF, on: true, account: 'pos@play', paying: 3 });
    press('Save and switch on');
    expect(await screen.findByText('Google Play is on')).toBeInTheDocument();
    expect(asked.at(-1)[2]).toMatchObject({ on: true, key: null });
    expect(screen.getByText('3 shops pay with Google Play')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch off' })).toBeInTheDocument();
  });

  it('a wrong entry is said at its field and nothing is switched on (negative)', async () => {
    show();
    answer = () => json({ errors: { key: ['Paste the key file first, then switch it on.'], product: ['Copy the product ID of the subscription from the Play Console.'] } }, 400);
    await screen.findByText('Google Play is off');
    press('Save and switch on');
    expect(await screen.findByText('Paste the key file first, then switch it on.')).toBeInTheDocument();
    expect(screen.getByText(/Copy the product ID/)).toBeInTheDocument();
    expect(screen.getByText('Google Play is off')).toBeInTheDocument();
  });

  it('shows the last problem with Google, and nothing at all when the server does not know this page yet', async () => {
    setup = { ...OFF, on: true, account: 'pos@play', problem: 'Google did not answer. Try again later.', problemAt: '2027-01-05T06:00:00Z' };
    show();
    expect(await screen.findByText(/Google did not answer/)).toBeInTheDocument();
    cleanup();
    setup = [];
    const { container } = show();
    await new Promise((done) => { setTimeout(done, 20); });
    expect(container.querySelector('details')).toBeNull();
  });
});
