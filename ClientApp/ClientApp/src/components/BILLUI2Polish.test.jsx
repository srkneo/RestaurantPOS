// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import ComplimentaryPanel from './ComplimentaryPanel';

// BILLUI2 (Mahesh, 19 Dec 2026): "Give a reason of 3 to 100 characters." stayed on screen after a good reason was typed,
// Customer GST details had its text against the border, and the summary box had no border.
const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'BillDialog.css'), 'utf8');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BILLUI2 bill window polish', () => {
  it('the reason error goes away when a reason is typed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ items: [{ id: 1, itemName: 'Masala Tea', quantity: 1, unitPrice: 20, complimentary: false }] }) })));
    render(<I18nProvider initialLang="en"><ToastProvider><ComplimentaryPanel orderId={3} needsPin={false} onCancel={() => {}} onDone={() => {}} /></ToastProvider></I18nProvider>);
    fireEvent.click(await screen.findByTestId('comp-whole'));
    fireEvent.click(screen.getByRole('button', { name: 'Make complimentary' }));
    expect(await screen.findByText('Give a reason of 3 to 100 characters.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'birthday' } });
    expect(screen.queryByText('Give a reason of 3 to 100 characters.')).toBeNull();
  });

  it('extra buttons keep their inner space and the summary has a border', () => {
    expect(css).toContain('padding: 4px 12px !important;');
    expect(css).toMatch(/\.pos-bill-summary \{[^}]*border: 1px solid var\(--pos-border-strong\);/);
  });

  it('negative: the old padding that Bootstrap px-0 overrode is gone', () => {
    expect(css).not.toContain('min-height: 40px; padding: 6px 14px; font-size: 14px; border-radius: 20px; }');
  });
});
