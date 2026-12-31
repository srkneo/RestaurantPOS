// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PhoneStaffPage from './PhoneStaffPage.jsx';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';

const SALT = 'ab'.repeat(16);
describe.skipIf(!hasSqlite)('OFFA17 page Staff of the offline app', () => {
  let shop;
  beforeEach(async () => {
    shop = await openShop();
    shop.good('PUT', '/api/phone/pin', { salt: SALT, proof: '12'.repeat(32) });
    window.fetch = vi.fn(async (url, { method = 'GET', body } = {}) => { const a = shop.call(method, url, body && JSON.parse(body)); return new Response(JSON.stringify(a.body), { status: a.status }); });
    render(<I18nProvider><ToastProvider><PhoneStaffPage /></ToastProvider></I18nProvider>);
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));

  it('adds a cashier with a PIN; the PIN itself is never sent', async () => {
    expect(await screen.findByText(/You work alone/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add a person' }));
    expect(screen.getByText(/A void or a free dish needs your PIN/)).toBeInTheDocument();
    type('Name of the person', 'Ravi');
    type('PIN of this person', '49a13');
    save();
    expect(await screen.findByRole('region', { name: 'Ravi' })).toHaveTextContent('Cashier');
    expect(JSON.stringify(window.fetch.mock.calls)).not.toContain('4913');
    expect(screen.getByText(/save no finger of the staff/)).toBeInTheDocument();
  });

  it('a short PIN, a used PIN and an empty name are said in the window (negative)', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add a person' }));
    type('Name of the person', 'Ravi');
    type('PIN of this person', '12');
    save();
    expect(shop.good('GET', '/api/phone/staff')).toEqual([]);
    type('PIN of this person', '4913');
    save();
    await screen.findByRole('region', { name: 'Ravi' });
    fireEvent.click(screen.getByRole('button', { name: 'Add a person' }));
    type('PIN of this person', '4913');
    save();
    expect(await screen.findByText('Somebody else already uses this PIN. Choose a different one.')).toBeInTheDocument();
    expect(screen.getByText('Enter a name of up to 100 characters.')).toBeInTheDocument();
  });

  it('somebody who left is switched off and keeps the name', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add a person' }));
    type('Name of the person', 'Ravi');
    type('PIN of this person', '4913');
    save();
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByLabelText('Works here'));
    save();
    await waitFor(() => expect(screen.getByRole('region', { name: 'Ravi' })).toHaveTextContent('Does not work here any more'));
    expect(shop.good('GET', '/api/phone/staff')).toMatchObject([{ name: 'Ravi', role: 'cashier', isActive: false }]);
  });
});
