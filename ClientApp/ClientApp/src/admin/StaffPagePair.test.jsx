// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { CapabilityProvider } from '../CapabilityContext';
import StaffPage from './StaffPage';

// KDS1b: Admin > Staff > Pair kitchen screen and Sign out this screen.
const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const STAFF = [
  { id: 'a1', email: 'owner@test.local', displayName: 'Owner', role: 'admin', isActive: true, isDevice: false },
  { id: 'k1', email: 'kitchen-ab12cd34@device.allinone-pos.local', displayName: 'Kitchen screen 1', role: 'kitchen', isActive: true, isDevice: true },
];

function mockApi({ capabilities = ['kitchen-screen'], pairResponse } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities }) };
    if (url === '/api/staff/kitchen-pair') return pairResponse ?? { ok: true, status: 200, json: async () => ({ deviceUserId: 'k2', name: 'Kitchen screen 2' }) };
    if (options?.method) return { ok: true, status: 200, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => STAFF };
  }));
  return calls;
}

const renderPage = () => render(<CapabilityProvider><I18nProvider><ToastProvider><StaffPage /></ToastProvider></I18nProvider></CapabilityProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('Staff page: pair kitchen screen', () => {
  it('pairs a new screen with the next free default name; a code with a space is accepted', async () => {
    const calls = mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pair kitchen screen' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Screen name')).toHaveValue('Kitchen screen 2');
    fireEvent.change(within(dialog).getByLabelText('Code shown on the screen'), { target: { value: '483 920' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pair' }));

    expect(await screen.findByText('Kitchen screen paired. It shows the kitchen orders now.')).toBeInTheDocument();
    const post = calls.find((c) => c.url === '/api/staff/kitchen-pair');
    expect(JSON.parse(post.options.body)).toEqual({ code: '483 920', name: 'Kitchen screen 2' });
  });

  it('can replace an existing kitchen screen', async () => {
    const calls = mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pair kitchen screen' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Code shown on the screen'), { target: { value: '483920' } });
    fireEvent.click(within(dialog).getByLabelText('Replace an existing kitchen screen'));
    expect(within(dialog).getByLabelText('Which screen')).toHaveValue('k1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pair' }));

    await screen.findByText('Kitchen screen paired. It shows the kitchen orders now.');
    const post = calls.find((c) => c.url === '/api/staff/kitchen-pair');
    expect(JSON.parse(post.options.body)).toEqual({ code: '483920', deviceUserId: 'k1' });
  });

  it('checks the code before sending: 6 digits needed', async () => {
    const calls = mockApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pair kitchen screen' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Code shown on the screen'), { target: { value: '48392' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pair' }));
    expect(await within(dialog).findByText('Type the 6-digit code shown on the screen.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/staff/kitchen-pair')).toBe(false);
  });

  it('shows the server message for a wrong or expired code', async () => {
    mockApi({
      pairResponse: { ok: false, status: 404, json: async () => ({ code: 'pair-code-invalid', message: 'This code is wrong or expired. Look at the screen for the current code.' }) },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pair kitchen screen' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Code shown on the screen'), { target: { value: '111111' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pair' }));
    expect(await within(dialog).findByText('This code is wrong or expired. Look at the screen for the current code.')).toBeInTheDocument();
  });

  it('opens with the code filled in from ?pair= (the QR path)', async () => {
    window.history.replaceState({}, '', '/admin/staff?pair=483920');
    mockApi();
    renderPage();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Code shown on the screen')).toHaveValue('483920');
  });

  it('hides Pair kitchen screen when the business has no kitchen screen', async () => {
    mockApi({ capabilities: ['loyalty'] });
    renderPage();
    await screen.findByText('Owner');
    await screen.findByRole('button', { name: 'Add staff' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Pair kitchen screen' })).not.toBeInTheDocument());
  });

  it('signs a screen out after asking (not for people)', async () => {
    const calls = mockApi();
    renderPage();
    const screenRow = (await screen.findByText('Kitchen screen 1')).closest('tr');
    const ownerRow = screen.getByText('Owner').closest('tr');
    expect(within(ownerRow).queryByRole('button', { name: 'Sign out this screen' })).not.toBeInTheDocument();
    fireEvent.click(within(screenRow).getByRole('button', { name: 'Sign out this screen' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Sign out Kitchen screen 1?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Kitchen screen 1 is signed out.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/staff/k1/sign-out-device' && c.options?.method === 'POST')).toBe(true);
  });
});
