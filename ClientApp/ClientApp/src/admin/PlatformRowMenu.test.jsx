// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PlatformPage from './PlatformPage';

const TENANTS = [
  { id: 1, name: 'Spice Garden', isActive: true, createdAt: '2026-11-14T00:00:00Z', outletCount: 1, staffCount: 4, lastOrderAt: '2026-11-14T10:30:00Z', outletType: 'restaurant' },
  { id: 2, name: 'Fresh Dairy', isActive: true, createdAt: '2026-11-29T00:00:00Z', outletCount: 1, staffCount: 1, lastOrderAt: null, outletType: 'dairy' },
  { id: 3, name: 'Closed Bakery', isActive: false, createdAt: '2026-11-14T00:00:00Z', outletCount: 1, staffCount: 1, lastOrderAt: null, outletType: null },
];

function mockApi(list = TENANTS) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return { ok: true, status: 200, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => list };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><PlatformPage /></ToastProvider></I18nProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('UX1 platform Businesses table and More menu', () => {
  it('shows Outlet type column, Features button, and More menu items in order per business', async () => {
    mockApi();
    renderPage();

    expect(await screen.findByRole('columnheader', { name: 'Outlet type' }, { timeout: 5000 })).toBeInTheDocument();

    const activeRow = screen.getByText('Spice Garden').closest('tr');
    expect(within(activeRow).getByText('Restaurant')).toBeInTheDocument();
    expect(within(activeRow).getByRole('button', { name: 'Features' })).toBeInTheDocument();
    expect(within(activeRow).getByRole('button', { name: 'More' })).toBeInTheDocument();

    fireEvent.click(within(activeRow).getByRole('button', { name: 'More' }));
    const activeMenu = activeRow.querySelector('.pos-more-menu');
    expect(activeMenu).toHaveClass('open');
    const activeItems = Array.from(activeMenu.querySelectorAll('.pos-more-item'));
    expect(activeItems.map((el) => el.textContent)).toEqual(['Payment', 'Subscription', 'Activity log', 'Support login', 'Disable']);
    expect(within(activeMenu).queryByRole('button', { name: 'Demo data' })).not.toBeInTheDocument();
    expect(within(activeMenu).getByRole('button', { name: 'Support login' })).not.toHaveClass('text-danger');
    expect(within(activeMenu).getByRole('button', { name: 'Disable' })).toHaveClass('text-danger');

    const emptyRow = screen.getByText('Fresh Dairy').closest('tr');
    expect(within(emptyRow).getByText('Dairy')).toBeInTheDocument();
    fireEvent.click(within(emptyRow).getByRole('button', { name: 'More' }));
    const emptyMenu = emptyRow.querySelector('.pos-more-menu');
    expect(Array.from(emptyMenu.querySelectorAll('.pos-more-item')).map((el) => el.textContent))
      .toEqual(['Payment', 'Subscription', 'Activity log', 'Demo data', 'Support login', 'Disable']);

    const disabledRow = screen.getByText('Closed Bakery').closest('tr');
    expect(within(disabledRow).getByText('Custom')).toBeInTheDocument();
    const disabledItems = Array.from(disabledRow.querySelectorAll('.pos-more-menu .pos-more-item'));
    expect(disabledItems.map((el) => el.textContent)).toEqual(['Payment', 'Subscription', 'Activity log', 'Demo data', 'Enable']);
  });

  it('asks for confirm naming the business before Disable, and Cancel does nothing', async () => {
    const calls = mockApi();
    renderPage();

    const row = (await screen.findByText('Fresh Dairy', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'More' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Disable' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Disable Fresh Dairy?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.options?.method === 'POST')).toBe(false);
  });

  it('shows Unlock owner sign-in in More menu when owner is locked and calls unlock endpoint (LOGIN1)', async () => {
    const lockedUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const calls = mockApi([
      ...TENANTS,
      { id: 4, name: 'Locked Dairy', isActive: true, createdAt: '2026-12-01T00:00:00Z', outletCount: 1, staffCount: 1, lastOrderAt: null, outletType: 'dairy', ownerLockedUntil: lockedUntil },
    ]);
    renderPage();

    const row = (await screen.findByText('Locked Dairy', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'More' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Unlock owner sign-in' }));

    expect(await screen.findByText('Owner sign-in unlocked for Locked Dairy.')).toBeInTheDocument();
    const unlockCall = calls.find((c) => c.url === '/api/platform/tenants/4/owner/unlock' && c.options?.method === 'POST');
    expect(unlockCall).toBeTruthy();
  });
});
