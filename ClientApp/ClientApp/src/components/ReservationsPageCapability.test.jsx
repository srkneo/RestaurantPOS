// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import ReservationsPage from './ReservationsPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const OFF = 'Reservations is not in your plan. Ask your provider to switch it on.';

const stub = (status, body) => {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/tables') return { ok: true, status: 200, json: async () => [] };
    return { ok: status < 300, status, json: async () => body };
  }));
};

const show = () => render(<I18nProvider><ToastProvider><ReservationsPage /></ToastProvider></I18nProvider>);

// C7a: the server answers 403 with a message when the business does not have reservations.
describe('Reservations page when the feature is switched off', () => {
  it('shows the server message, no New reservation button and no Try again', async () => {
    stub(403, { message: OFF, capability: 'reservations' });
    show();
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New reservation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByText('No reservations for this day.')).not.toBeInTheDocument();
  });

  it('a 403 without a message shows the general error and no booking button', async () => {
    stub(403, null);
    show();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New reservation' })).not.toBeInTheDocument();
  });

  it('other server errors still offer Try again and the booking button', async () => {
    stub(500, {});
    show();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New reservation' })).toBeInTheDocument();
    expect(screen.queryByText(OFF)).not.toBeInTheDocument();
  });

  it('feature on: an empty day shows as before', async () => {
    stub(200, []);
    show();
    expect(await screen.findByText('No reservations for this day.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New reservation' })).toBeInTheDocument();
  });
});
