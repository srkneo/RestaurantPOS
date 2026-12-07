// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterSettingsCard from './PrinterSettingsCard';
import { PrintTestPage } from './PrintPages';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('PRN0 Printer settings and test receipt', () => {
  it('shows Printer on this device with Browser print window, saves paper width, and opens Test print', () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);

    render(
      <MemoryRouter>
        <I18nProvider>
          <ToastProvider>
            <PrinterSettingsCard />
          </ToastProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Printer on this device' })).toBeInTheDocument();
    const routeSelect = screen.getByLabelText('Print with');
    expect(Array.from(routeSelect.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Browser print window']);
    expect(routeSelect).toHaveValue('browser');

    const widthSelect = screen.getByLabelText('Paper width');
    fireEvent.change(widthSelect, { target: { value: '58' } });
    expect(JSON.parse(localStorage.getItem('pos.printer'))).toEqual({ route: 'browser', widthMm: 58 });
    expect(screen.getByText('This choice is saved on this device only.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Test print' }));
    expect(open).toHaveBeenCalledWith('/print/test?auto=1', '_blank', 'noopener');
  });

  it('renders the test receipt with business name, Gujarati and Hindi greetings, and calibration box', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/about') return { ok: true, json: async () => ({ companyName: 'Vyom Solutions', productName: 'AllInOne POS' }) };
      if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en' }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));

    render(
      <MemoryRouter initialEntries={['/print/test']}>
        <I18nProvider>
          <Routes>
            <Route path="/print/test" element={<PrintTestPage />} />
          </Routes>
        </I18nProvider>
      </MemoryRouter>,
    );

    const receipt = await screen.findByTestId('test-receipt');
    expect(receipt).toHaveTextContent('Test print');
    expect(receipt).toHaveTextContent('નમસ્તે');
    expect(receipt).toHaveTextContent('नमस्ते');
    expect(screen.getByTestId('test-calibration-box')).toBeInTheDocument();
  });
});
