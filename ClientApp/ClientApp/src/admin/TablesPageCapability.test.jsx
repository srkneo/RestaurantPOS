// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import TablesPage from './TablesPage';

const TABLES_OFF = 'Tables is not in your plan. Ask your provider to switch it on.';

function mockTables(response) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    return response;
  }));
  return calls;
}

const renderPage = () => render(<MemoryRouter><I18nProvider><ToastProvider><TablesPage /></ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// C7d: a business without tables sees the server's plan message instead of the tables list.
describe('Tables page when the business has no tables', () => {
  it('shows the server message without Add table, QR codes or Try again', async () => {
    mockTables({ ok: false, status: 403, json: async () => ({ message: TABLES_OFF, capability: 'tables' }) });
    renderPage();
    expect(await screen.findByText(TABLES_OFF)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tables' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add table' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'QR codes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('a 403 without a message (wrong role) shows the general error, still without Try again', async () => {
    mockTables({ ok: false, status: 403, json: async () => { throw new Error('empty body'); } });
    renderPage();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add table' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('other errors stay as before: general error with Try again and Add table', async () => {
    mockTables({ ok: false, status: 500, json: async () => ({}) });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add table' })).toBeInTheDocument();
    expect(screen.queryByText(TABLES_OFF)).not.toBeInTheDocument();
  });

  it('with tables the list and Add table are shown and no plan message', async () => {
    mockTables({ ok: true, status: 200, json: async () => [{ id: 1, tableNumber: 'Terrace', isActive: true, sortOrder: 1, used: false }] });
    renderPage();
    expect(await screen.findByText('Terrace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add table' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'QR codes' })).toBeInTheDocument();
    expect(screen.queryByText(TABLES_OFF)).not.toBeInTheDocument();
  });
});
