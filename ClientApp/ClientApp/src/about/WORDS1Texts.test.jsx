// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { clearAbout } from './about';
import SupportLine from './SupportLine';
import OrderDoneButton from '../components/OrderDoneButton';
import en from '../i18n/en.json';

afterEach(() => {
  cleanup();
  clearAbout();
  vi.unstubAllGlobals();
});
const show = (node, answer) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => answer })));
  render(<I18nProvider initialLang="en"><ToastProvider>{node}</ToastProvider></I18nProvider>);
};

// WORDS1 (owner, 24 Dec 2026): texts the question study found confusing.
describe('WORDS1', () => {
  it('names the provider with a phone link; without a phone there is no line (negative)', async () => {
    show(<SupportLine />, { companyName: 'Vyom Solutions', phone: '+91 97235 38000' });
    expect(await screen.findByRole('link', { name: '+91 97235 38000' })).toHaveAttribute('href', 'tel:+919723538000');
    expect(screen.getByText(/Your provider: Vyom Solutions,/)).toBeInTheDocument();
    cleanup();
    clearAbout();
    show(<SupportLine />, { companyName: 'Vyom Solutions', phone: null });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByText(/Your provider/)).not.toBeInTheDocument();
  });

  it('says on a paid table why it is still busy, not on a takeaway (negative)', async () => {
    show(<OrderDoneButton orderId={1} />, { id: 1, tableId: 5, status: 'Served' });
    expect(await screen.findByText(/the table stays busy until you press this/)).toBeInTheDocument();
    cleanup();
    show(<OrderDoneButton orderId={1} />, { id: 1, tableId: null, status: 'Ready' });
    expect(await screen.findByRole('button')).toBeInTheDocument();
    expect(screen.queryByText(/the table stays busy/)).not.toBeInTheDocument();
  });

  it('splitting an order and splitting a bill have different names', () => {
    expect(en['orders.split']).toBe('Split order');
    expect(en['split.button']).toBe('Split bill');
  });
});
