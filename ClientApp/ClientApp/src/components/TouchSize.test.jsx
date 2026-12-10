// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import KitchenDisplay from './KitchenDisplay';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// TOUCH1: Settings > Touch size Large gives bigger POS tiles and kitchen tickets and buttons.
const kitchenCss = readFileSync(resolve(__dirname, './KitchenDisplay.css'), 'utf8');
const posCss = readFileSync(resolve(__dirname, './POSMenu.css'), 'utf8');
const posJsx = readFileSync(resolve(__dirname, './POSMenu.jsx'), 'utf8');

function stub(settings) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/orders') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return settings ? { ok: true, json: async () => settings } : { ok: false, json: async () => ({}) };
    return { ok: false, json: async () => ({}) };
  }));
}

function renderKitchen() {
  return render(<MemoryRouter><I18nProvider><ToastProvider><KitchenDisplay /></ToastProvider></I18nProvider></MemoryRouter>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('TOUCH1 touch size', () => {
  it('kitchen: Large adds the large touch class', async () => {
    stub({ touchSize: 'large' });
    const { container } = renderKitchen();
    await waitFor(() => expect(container.querySelector('.kds')).toHaveClass('kds-touch-large'), { timeout: 5000 });
  });

  it('kitchen: Normal, no setting or a failed settings call keep the normal layout', async () => {
    for (const settings of [{ touchSize: 'normal' }, {}, null]) {
      stub(settings);
      const { container } = renderKitchen();
      await screen.findByRole('heading', { level: 1 }, { timeout: 5000 });
      await new Promise((r) => setTimeout(r, 50));
      expect(container.querySelector('.kds')).not.toHaveClass('kds-touch-large');
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it('kitchen CSS: large tickets and buttons are bigger than normal', () => {
    expect(kitchenCss).toMatch(/\.kds-touch-large \.kds-grid \{[^}]*minmax\(380px/);
    expect(kitchenCss).toMatch(/\.kds-touch-large \.kds-start, \.kds-touch-large \.kds-ready \{[^}]*min-height: 80px/);
    expect(kitchenCss).toMatch(/\.kds-touch-large \.kds-call-again, \.kds-touch-large \.kds-handed-over \{[^}]*min-height: 64px/);
  });

  it('POS: Large gives bigger tiles and buttons, two columns stay on phones', () => {
    expect(posJsx).toMatch(/touchSize === 'large' \? ' pos-touch-large'/);
    expect(posCss).toMatch(/\.pos-touch-large \.pos-item \{[^}]*min-height: 170px/);
    expect(posCss).toMatch(/\.pos-touch-large \.pos-qty-btn \{[^}]*height: 56px/);
    expect(posCss).toMatch(/@media \(min-width: 576px\) \{\s*\.pos-touch-large \.pos-items \{[^}]*minmax\(220px/);
  });
});
