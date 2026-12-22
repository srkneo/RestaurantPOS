// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import BusinessTypeCard from './BusinessTypeCard';

const auth = vi.hoisted(() => ({ roles: ['admin'], refresh: null }));
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: auth.roles }, refresh: auth.refresh }) }));

const TYPES = [
  { key: 'restaurant', name: 'Restaurant', tier: 'full', monthly: 500, yearly: 5000 },
  { key: 'grocery', name: 'Grocery store or supermarket', tier: 'full', monthly: 500, yearly: 5000 },
  { key: 'tea-stall', name: 'Tea and coffee stall', tier: 'shop', monthly: 300, yearly: 3000 },
  { key: 'new-type', name: 'Added later', tier: 'shop', monthly: 300, yearly: 3000 },
];

let calls;
let answer;
beforeEach(() => {
  auth.roles = ['admin'];
  auth.refresh = vi.fn();
  calls = [];
  answer = { ok: true, status: 200, json: async () => ({ outletType: 'restaurant', tier: 'full', monthly: 500, yearly: 5000 }) };
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, body: options?.body ? JSON.parse(options.body) : null });
    return url === '/api/signup/plans' ? { ok: true, status: 200, json: async () => ({ types: TYPES }) } : answer;
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const onChanged = vi.fn();
const show = (outletType = 'tea-stall') => render(<I18nProvider><ToastProvider><BusinessTypeCard outletType={outletType} onChanged={onChanged} /></ToastProvider></I18nProvider>);
const posts = () => calls.filter((c) => c.url === '/api/subscription/type');
async function pickRestaurant() {
  fireEvent.click(await screen.findByRole('button', { name: 'Change type of business' }));
  expect(screen.getByRole('button', { name: 'Change type of business' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Tea and coffee stall' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Restaurant' }));
  fireEvent.click(screen.getByRole('button', { name: 'Change type of business' }));
  return screen.getByRole('dialog', { name: 'Change to Restaurant?' });
}

describe('SIGN2b type of business', () => {
  it('asks first with the new price, then changes it and reads the features again', async () => {
    show();
    expect(screen.getByTestId('business-type')).toHaveTextContent('Tea and coffee stall');
    const dialog = await pickRestaurant();
    expect(dialog).toHaveTextContent('₹500 a month and applies from your next payment');
    expect(posts()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, change' }));
    await waitFor(() => expect(auth.refresh).toHaveBeenCalled());
    expect(posts()[0].body).toEqual({ outletType: 'restaurant' });
    expect(onChanged).toHaveBeenCalled();
    expect(await screen.findByText('Your business is now: Restaurant.')).toBeInTheDocument();
  });

  it('Cancel sends nothing (neg)', async () => {
    show();
    const dialog = await pickRestaurant();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it('shows why the server refused and changes nothing (neg)', async () => {
    answer = { ok: false, status: 409, json: async () => ({ message: 'Close or cancel your open orders first, then change the type of business.', code: 'open-orders' }) };
    show();
    fireEvent.click(within(await pickRestaurant()).getByRole('button', { name: 'Yes, change' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Close or cancel your open orders first');
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it('a manager sees the type but cannot change it, and an old server shows nothing (neg)', async () => {
    auth.roles = ['manager'];
    show();
    await waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('business-type')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    show(null);
    expect(screen.queryByTestId('business-type')).toBeNull();
  });
});
