// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import KitchenDisplay from './KitchenDisplay';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Kitchen screen Call again (TOK1b)', () => {
  it('shows ready tokens with Call again, posts call API and shows 409/429 server message', async () => {
    const calls = [];
    let callReply = { ok: true, status: 200, json: async () => ({ orderId: 4, tokenNumber: 99 }) };
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (url === '/api/orders') {
        return {
          ok: true,
          json: async () => [
            { id: 4, tokenNumber: 99, orderType: 'Takeaway', customerName: 'Asha', status: 'Ready', version: 2, createdAt: new Date().toISOString(), items: [] },
          ],
        };
      }
      if (url === '/api/tokens/4/call') return callReply;
      return { ok: false, json: async () => ({}) };
    }));

    render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);

    const readySection = await screen.findByRole('region', { name: 'Ready tokens' }, { timeout: 5000 });
    expect(screen.queryByRole('article', { name: 'Token 99' })).not.toBeInTheDocument();
    const callBtn = within(readySection).getByRole('button', { name: 'Call again' });
    fireEvent.click(callBtn);

    expect(await screen.findByText('Calling token 99.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/tokens/4/call' && c.options?.method === 'POST')).toBe(true);

    callReply = { ok: false, status: 409, json: async () => ({ code: 'not-ready', message: 'Only a ready token can be called.' }) };
    fireEvent.click(callBtn);
    expect(await screen.findByText('Only a ready token can be called.')).toBeInTheDocument();
  });
});
