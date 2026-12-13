// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { CapabilityProvider } from '../CapabilityContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';
import MenuPage from '../admin/MenuPage';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// QA2b: the Credit note button (bill window) and the Combo entry (menu row) follow the credit-notes and combos features.
const BILL = {
  id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Paid', total: 500, discount: 0, amountPaid: 500, amountDue: 0,
  version: 2, printCount: 1, payments: [],
};
const CATEGORIES = [{ id: 1, name: 'Snacks', sortOrder: 1, isActive: true }];
const ITEMS = [
  { id: 10, name: 'Samosa', price: 15, categoryId: 1, category: 'Snacks', description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 1 },
];

// capabilities: the list the server answers, or null = the server cannot answer (500, everything stays on).
function mockApi(capabilities, roles) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push(`${options?.method ?? 'GET'} ${url}`);
    const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (url === '/api/auth/me') return json(200, { email: 'x@test.local', roles });
    if (url === '/api/me/capabilities') return capabilities === null ? json(500, {}) : json(200, { capabilities });
    if (url === '/api/print-settings') return json(200, { paperWidth: 80, printLanguage: 'en', upiReady: false });
    if (url === '/api/orders/3/bill') return json(200, BILL);
    if (String(url).endsWith('/categories')) return json(200, CATEGORIES);
    if (String(url).endsWith('/stations')) return json(200, []);
    if (String(url).startsWith('/api/admin/')) return json(200, ITEMS);
    return json(404, {});
  }));
  return calls;
}

const renderBill = () => render(
  <I18nProvider initialLang="en"><AuthProvider><CapabilityProvider><ToastProvider>
    <BillDialog orderId={3} onClose={() => {}} />
  </ToastProvider></CapabilityProvider></AuthProvider></I18nProvider>,
);

const renderMenu = () => render(
  <MemoryRouter><I18nProvider initialLang="en"><AuthProvider><CapabilityProvider><ToastProvider>
    <MenuPage />
  </ToastProvider></CapabilityProvider></AuthProvider></I18nProvider></MemoryRouter>,
);

const asked = (calls) => waitFor(() => expect(calls).toContain('GET /api/me/capabilities'));

async function moreLabels() {
  const row = (await screen.findByText('Samosa', {}, { timeout: 5000 })).closest('tr');
  fireEvent.click(within(row).getByRole('button', { name: 'More' }));
  return () => [...row.querySelectorAll('.pos-more-item')].map((b) => b.textContent);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Buttons follow their feature (QA2b)', () => {
  it('a business without credit notes gets no Credit note button', async () => {
    const calls = mockApi(['stock', 'simple-counter', 'shifts', 'expenses'], ['manager']);
    renderBill();
    expect(await screen.findByRole('button', { name: 'Print bill' }, { timeout: 5000 })).toBeInTheDocument();
    await asked(calls);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Credit note' })).not.toBeInTheDocument());
  });

  it('a business with credit notes keeps the Credit note button', async () => {
    const calls = mockApi(['shifts', 'credit-notes', 'expenses'], ['manager']);
    renderBill();
    await asked(calls);
    expect(await screen.findByRole('button', { name: 'Credit note' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('when the server cannot answer, the Credit note button stays (the server still refuses)', async () => {
    const calls = mockApi(null, ['manager']);
    renderBill();
    await asked(calls);
    expect(await screen.findByRole('button', { name: 'Credit note' }, { timeout: 5000 })).toBeInTheDocument();
  });

  it('a business without combos gets no Combo entry in the menu row', async () => {
    const calls = mockApi(['stock', 'simple-counter', 'shifts', 'expenses'], ['admin']);
    renderMenu();
    await asked(calls);
    const labels = await moreLabels();
    await waitFor(() => expect(labels()).not.toContain('Combo'));
    expect(labels()).toContain('Sizes & extras');
    expect(labels()).toContain('Delete');
  });

  it('a business with combos keeps the Combo entry', async () => {
    const calls = mockApi(['stock', 'combos'], ['admin']);
    renderMenu();
    await asked(calls);
    const labels = await moreLabels();
    await waitFor(() => expect(labels()).toContain('Combo'));
  });
});
