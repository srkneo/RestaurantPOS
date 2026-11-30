// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { CapabilityProvider, SETUP_STEP_CAPABILITIES, SETTINGS_SECTION_CAPABILITIES } from '../CapabilityContext';
import SetupPage from './SetupPage';

// FIX7: the setup checklist shows only the steps of the features the business has (GET /api/me/capabilities, C8).
const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const owner = { email: 'owner@pos.local', roles: ['admin'] };

const OPEN = {
  '/api/admin/store': { restaurantName: 'Anand Dairy', outletName: 'Main', phone: '9429549007', gstin: null },
  '/api/admin/menu/items': [{ id: 1, name: 'Milk' }],
  '/api/admin/tables': [],
  '/api/staff': [{ id: 'a', email: 'owner@test.local' }],
  '/api/admin/billing-settings': { taxMode: 'None', upiId: null },
  '/api/admin/tables/qr-setting': { enabled: false },
};

const READY = {
  ...OPEN,
  '/api/admin/billing-settings': { taxMode: 'None', upiId: 'dairy@okaxis' },
  '/api/staff': [{ id: 'a', email: 'owner@test.local' }, { id: 'b', email: 'cashier@test.local' }],
};

function stubApi(capabilities, answers = OPEN) {
  const fn = vi.fn(async (url) => {
    if (url === '/api/me/capabilities') {
      return capabilities === null
        ? { ok: false, status: 500, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ capabilities }) };
    }
    return { ok: true, status: 200, json: async () => answers[url] };
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

const urls = (fn) => fn.mock.calls.map((c) => c[0]);
const renderPage = () => render(<MemoryRouter><CapabilityProvider><I18nProvider><SetupPage /></I18nProvider></CapabilityProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  auth.value = { user: null };
});

describe('Setup checklist per feature (FIX7)', () => {
  it('a business without tables and QR ordering sees no Tables and no QR ordering step', async () => {
    auth.value = { user: owner };
    stubApi(['tokens', 'kitchen-screen', 'stock', 'sell-by-weight', 'simple-counter']);
    renderPage();
    expect(await screen.findByText('3 steps left before the first day of billing.')).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Store details' })).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Staff' })).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Tables' })).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'QR ordering' })).not.toBeInTheDocument();
  });

  it('never asks for the tables or the QR setting of a business without them', async () => {
    auth.value = { user: owner };
    const fn = stubApi(['stock', 'simple-counter']);
    renderPage();
    expect(await screen.findByText('3 steps left before the first day of billing.')).toBeInTheDocument();
    expect(urls(fn)).toContain('/api/admin/store');
    expect(urls(fn)).not.toContain('/api/admin/tables');
    expect(urls(fn)).not.toContain('/api/admin/tables/qr-setting');
  });

  it('a hidden step never counts as not done', async () => {
    auth.value = { user: owner };
    localStorage.setItem('pos.setup.printerTested', 'yes');
    stubApi(['stock', 'simple-counter'], READY);
    renderPage();
    expect(await screen.findByText('All set. You are ready for the first day of billing.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Tables' })).not.toBeInTheDocument();
  });

  it('a restaurant with tables and QR ordering still sees both steps and Tables counts', async () => {
    auth.value = { user: owner };
    const fn = stubApi(['tables', 'qr-ordering', 'tokens', 'kitchen-screen']);
    renderPage();
    expect(await screen.findByText('4 steps left before the first day of billing.')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Tables' })).getByText('To do')).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'QR ordering' })).toBeInTheDocument();
    expect(urls(fn)).toContain('/api/admin/tables');
    expect(urls(fn)).toContain('/api/admin/tables/qr-setting');
  });

  it('tables on and QR ordering off shows Tables and hides QR ordering', async () => {
    auth.value = { user: owner };
    const fn = stubApi(['tables']);
    renderPage();
    expect(await screen.findByText('4 steps left before the first day of billing.')).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Tables' })).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'QR ordering' })).not.toBeInTheDocument();
    expect(urls(fn)).not.toContain('/api/admin/tables/qr-setting');
  });

  it('when the feature list cannot be read every step is shown (an offline till keeps working)', async () => {
    auth.value = { user: owner };
    stubApi(null);
    renderPage();
    expect(await screen.findByText('4 steps left before the first day of billing.')).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Tables' })).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'QR ordering' })).toBeInTheDocument();
  });

  it('the shared map names the capability of each step and Settings section', () => {
    expect(SETUP_STEP_CAPABILITIES).toEqual({ tables: 'tables', qr: 'qr-ordering' });
    expect(SETTINGS_SECTION_CAPABILITIES).toEqual({ tokens: 'tokens' });
  });
});
