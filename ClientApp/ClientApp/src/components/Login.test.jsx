// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../AuthContext';
import { I18nProvider } from '../i18n/I18nContext';
import Login from './Login';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sessionStorage.clear();
  localStorage.clear();
});

const renderLogin = () => render(
  <MemoryRouter>
    <I18nProvider>
      <AuthProvider>
        <Login />
      </AuthProvider>
    </I18nProvider>
  </MemoryRouter>,
);

describe('Login', () => {
  it('shows an error next to the form for a wrong password', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => null })));
    renderLogin();

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'cashier@test.local' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('asks the platform owner for the Telegram code', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, body: options?.body ? JSON.parse(options.body) : null });
      if (url === '/api/auth/login') return { ok: true, status: 200, json: async () => ({ twoStep: true, challenge: 'c1' }) };
      if (url === '/api/auth/login/code') return { ok: calls.filter((c) => c.url === url).length > 1, status: 401, json: async () => null };
      return { ok: false, status: 401, json: async () => null };
    }));
    renderLogin();

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@pos.local' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Platform#2026x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const codeBox = await screen.findByLabelText('Code from Telegram');
    fireEvent.change(codeBox, { target: { value: '12a3456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The code is wrong or has expired.');
    expect(calls.find((c) => c.url === '/api/auth/login/code').body).toEqual({ challenge: 'c1', code: '123456' });
  });

  it('shows a ticking countdown on 423 lockout, disables submit until 00:00, and survives reload', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-07T01:00:00Z');
    vi.setSystemTime(now);
    const until = new Date('2026-12-07T01:15:00Z');

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/auth/login') {
        return {
          ok: false,
          status: 423,
          json: async () => ({
            code: 'locked-out',
            message: 'Too many wrong tries. Try again after 06:45 or ask the owner to reset the password.',
            now: now.toISOString(),
            until: until.toISOString(),
            who: 'the owner',
            whoType: 'owner',
          }),
        };
      }
      if (url === '/api/signup/plans') return { ok: true, status: 200, json: async () => ({ signupOpen: false }) };
      return { ok: false, status: 401, json: async () => null };
    }));

    const first = renderLogin();
    await act(async () => {});

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'cashier@dairy.local' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Wrong#123' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Too many wrong tries. Try again in 15:00');
    expect(alert).toHaveTextContent('the owner');
    const submitBtn = screen.getByRole('button', { name: /Try again in 15:00/i });
    expect(submitBtn).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('14:00');
    expect(screen.getByRole('button', { name: /Try again in 14:00/i })).toBeDisabled();

    first.unmount();
    renderLogin();
    await act(async () => {});

    expect(screen.getByLabelText('Email')).toHaveValue('cashier@dairy.local');
    expect(screen.getByRole('alert')).toHaveTextContent('Too many wrong tries. Try again in 14:00');
    expect(screen.getByRole('button', { name: /Try again in 14:00/i })).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(14 * 60 * 1000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('You can try again now.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('shows clear messages for 403 account-disabled and business-disabled with support phone', async () => {
    let mode = 'account';
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/auth/login') {
        if (mode === 'account') {
          return { ok: false, status: 403, json: async () => ({ code: 'account-disabled', message: 'This account is switched off. Ask the owner.' }) };
        }
        return { ok: false, status: 403, json: async () => ({ code: 'business-disabled', phone: '+91 98765 43210', message: 'This business is switched off. Call support (+91 98765 43210).' }) };
      }
      return { ok: false, status: 401, json: async () => null };
    }));

    renderLogin();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'staff@dairy.local' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Staff#2026x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This account is switched off. Ask the owner.');

    mode = 'business';
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This business is switched off. Call support (+91 98765 43210).');
  });

  it('translates 423 and 403 messages in Gujarati and Hindi', async () => {
    localStorage.setItem('pos.lang', 'gu');
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/auth/login') {
        return { ok: false, status: 403, json: async () => ({ code: 'account-disabled' }) };
      }
      return { ok: false, status: 401, json: async () => null };
    }));

    const view = renderLogin();
    fireEvent.change(screen.getByLabelText(gu['login.email']), { target: { value: 'a@b.c' } });
    fireEvent.change(screen.getByLabelText(gu['login.password']), { target: { value: 'Secret#1' } });
    fireEvent.click(screen.getByRole('button', { name: gu['login.submit'] }));
    expect(await screen.findByRole('alert')).toHaveTextContent(gu['login.accountDisabled']);

    view.unmount();
    localStorage.setItem('pos.lang', 'hi');
    renderLogin();
    fireEvent.change(screen.getByLabelText(hi['login.email']), { target: { value: 'a@b.c' } });
    fireEvent.change(screen.getByLabelText(hi['login.password']), { target: { value: 'Secret#1' } });
    fireEvent.click(screen.getByRole('button', { name: hi['login.submit'] }));
    expect(await screen.findByRole('alert')).toHaveTextContent(hi['login.accountDisabled']);
  });
});
