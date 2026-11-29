// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { CapabilityProvider } from '../CapabilityContext';
import NavGroup from './NavGroup';

const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const owner = { email: 'owner@pos.local', roles: ['admin'] };
const MENU_ITEMS = [
  { to: '/admin/menu', label: 'Menu' },
  { to: '/stock', label: 'Stock' },
  { to: '/admin/tables', label: 'Tables' },
];
const KITCHEN_ITEMS = [
  { to: '/kitchen', label: 'Kitchen screen' },
  { to: '/tokens', label: 'Token screen' },
];

function stubCapabilities(capabilities) {
  const fn = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ capabilities }) }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const renderGroup = (label, items) => render(
  <MemoryRouter><CapabilityProvider><NavGroup label={label} items={items} /></CapabilityProvider></MemoryRouter>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

describe('Main menu hides pages the business does not have (C8)', () => {
  it('leaves Stock out of the group when stock is off', async () => {
    auth.value = { user: owner };
    const fetchMock = stubCapabilities(['tables']);
    renderGroup('Menu & stock', MENU_ITEMS);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Menu & stock/ }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Stock' })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Menu' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tables' })).toBeInTheDocument();
  });

  it('a group left with one page becomes a plain link', async () => {
    auth.value = { user: owner };
    stubCapabilities([]);
    renderGroup('Menu & stock', MENU_ITEMS);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Menu & stock/ })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Menu' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Stock' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tables' })).not.toBeInTheDocument();
  });

  it('a group with no page left is not shown', async () => {
    auth.value = { user: owner };
    stubCapabilities(['tables']);
    renderGroup('Kitchen', KITCHEN_ITEMS);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Kitchen/ })).not.toBeInTheDocument());
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('shows every page when the business has them all', async () => {
    auth.value = { user: owner };
    const fetchMock = stubCapabilities(['tables', 'stock', 'kitchen-screen', 'tokens']);
    renderGroup('Menu & stock', MENU_ITEMS);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Menu & stock/ }));
    expect(await screen.findByRole('link', { name: 'Stock' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Menu' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tables' })).toBeInTheDocument();
  });

  it('the platform owner is not asked and sees every page', () => {
    auth.value = { user: { email: 'mahesh@pos.local', roles: ['platform'] } };
    const fetchMock = stubCapabilities([]);
    renderGroup('Menu & stock', MENU_ITEMS);
    fireEvent.click(screen.getByRole('button', { name: /Menu & stock/ }));
    expect(screen.getByRole('link', { name: 'Stock' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
