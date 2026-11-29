// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import QrSheetPage from './QrSheetPage';

const QR_OFF = 'QR ordering is not in your plan. Ask your provider to switch it on.';

function mockQr(tablesResponse) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/admin/tables/qr') return tablesResponse;
    return { ok: true, status: 200, json: async () => ({ enabled: true }) };
  }));
}

const renderPage = () => render(<MemoryRouter><I18nProvider><ToastProvider><QrSheetPage /></ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// C7e: a business without QR ordering sees the server's plan message instead of the QR codes and the switch.
describe('QR sheet when the business has no QR ordering', () => {
  it('shows the server message without the switch, QR codes or Try again', async () => {
    mockQr({ ok: false, status: 403, json: async () => ({ message: QR_OFF, capability: 'qr-ordering' }) });
    renderPage();
    expect(await screen.findByText(QR_OFF)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Table QR codes' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Guests can order from the QR code' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('a 403 without a message (wrong role) shows the general error, still without Try again', async () => {
    mockQr({ ok: false, status: 403, json: async () => { throw new Error('empty body'); } });
    renderPage();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Guests can order from the QR code' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('other errors stay as before: general error with Try again and the switch', async () => {
    mockQr({ ok: false, status: 500, json: async () => ({}) });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Guests can order from the QR code' })).toBeInTheDocument();
    expect(screen.queryByText(QR_OFF)).not.toBeInTheDocument();
  });

  it('with QR ordering the codes and the switch are shown and no plan message', async () => {
    mockQr({ ok: true, status: 200, json: async () => [{ id: 3, tableNumber: '5', token: 'tok5' }] });
    renderPage();
    expect(await screen.findByRole('img', { name: 'Table 5' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Guests can order from the QR code' })).toBeChecked();
    expect(screen.queryByText(QR_OFF)).not.toBeInTheDocument();
  });
});
