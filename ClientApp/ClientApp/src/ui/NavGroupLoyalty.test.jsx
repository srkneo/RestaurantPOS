// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { CapabilityProvider, capabilityFor } from '../CapabilityContext';
import RequireCapability from '../components/RequireCapability';
import NavGroup from './NavGroup';

const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const owner = { email: 'owner@pos.local', roles: ['admin'] };
const support = { email: 'support@pos.local', roles: ['admin', 'support'] };
const ORDER_ITEMS = [
  { to: '/orders', label: 'Orders' },
  { to: '/customers', label: 'Loyalty guests' },
  { to: '/day-close', label: 'Day close' },
];
const OFF = 'This feature is not in your plan. Ask your provider to switch it on.';

function stubCapabilities(capabilities) {
  const fn = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ capabilities }) }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const renderGroup = () => render(
  <MemoryRouter><CapabilityProvider><NavGroup label="Orders menu" items={ORDER_ITEMS} /></CapabilityProvider></MemoryRouter>,
);

const renderPage = () => render(
  <MemoryRouter><I18nProvider><CapabilityProvider>
    <RequireCapability capability={capabilityFor('/customers')}><p>Guests page</p></RequireCapability>
  </CapabilityProvider></I18nProvider></MemoryRouter>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

describe('FIX6 Loyalty guests follows the loyalty feature', () => {
  it('owner without loyalty: Loyalty guests is not in the menu', async () => {
    auth.value = { user: owner };
    const fetchMock = stubCapabilities(['tables', 'stock']);
    renderGroup();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Orders menu/ }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Loyalty guests' })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Orders' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Day close' })).toBeInTheDocument();
  });

  it('support session without loyalty: the same menu as the owner', async () => {
    auth.value = { user: support };
    const fetchMock = stubCapabilities(['tables', 'stock']);
    renderGroup();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Orders menu/ }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Loyalty guests' })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Orders' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Day close' })).toBeInTheDocument();
  });

  it('with loyalty: Loyalty guests is in the menu', async () => {
    auth.value = { user: owner };
    stubCapabilities(['loyalty']);
    renderGroup();
    fireEvent.click(await screen.findByRole('button', { name: /Orders menu/ }));
    expect(await screen.findByRole('link', { name: 'Loyalty guests' })).toHaveAttribute('href', '/customers');
  });

  it('server not reachable: every page stays (offline till)', async () => {
    auth.value = { user: owner };
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    renderGroup();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Orders menu/ }));
    expect(await screen.findByRole('link', { name: 'Loyalty guests' })).toBeInTheDocument();
  });

  it('the Loyalty guests address shows not in your plan without loyalty', async () => {
    auth.value = { user: owner };
    stubCapabilities(['tables']);
    renderPage();
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.queryByText('Guests page')).not.toBeInTheDocument();
  });

  it('the Loyalty guests address opens with loyalty', async () => {
    auth.value = { user: owner };
    stubCapabilities(['loyalty']);
    renderPage();
    expect(await screen.findByText('Guests page')).toBeInTheDocument();
    expect(screen.queryByText(OFF)).not.toBeInTheDocument();
  });

  it('capabilityFor maps /customers to loyalty', () => {
    expect(capabilityFor('/customers')).toBe('loyalty');
    expect(capabilityFor('/customers/12')).toBe('loyalty');
    expect(capabilityFor('/customersx')).toBeUndefined();
  });
});
