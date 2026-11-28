// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import StockPage from './StockPage';

vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: ['manager'] } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const OFF = 'Stock is not in your plan. Ask your provider to switch it on.';

const stub = (status, body) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: status < 300, status, json: async () => body })));
};

const show = () => render(<I18nProvider><ToastProvider><StockPage /></ToastProvider></I18nProvider>);

// C7c: the server answers 403 with a message when the business does not have stock.
describe('Stock page when the feature is switched off', () => {
  it('shows the server message, no Add stock item, no Stock report and no Try again', async () => {
    stub(403, { message: OFF, capability: 'stock' });
    show();
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add stock item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Stock report' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByText('No stock items yet.')).not.toBeInTheDocument();
  });

  it('a 403 without a message shows the general error and no Add stock item', async () => {
    stub(403, null);
    show();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add stock item' })).not.toBeInTheDocument();
  });

  it('other server errors still offer Try again and the manager buttons', async () => {
    stub(500, {});
    show();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add stock item' })).toBeInTheDocument();
    expect(screen.queryByText(OFF)).not.toBeInTheDocument();
  });

  it('feature on: an empty list shows as before', async () => {
    stub(200, []);
    show();
    expect(await screen.findByText('No stock items yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add stock item' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stock report' })).toBeInTheDocument();
  });
});
