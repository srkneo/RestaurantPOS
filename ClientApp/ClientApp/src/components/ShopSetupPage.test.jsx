// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from '../AuthContext';
import { I18nProvider } from '../i18n/I18nContext';
import Login from './Login';
import ShopSetupPage from './ShopSetupPage';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const answer = (status, body) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body });

// types: null = the POS is set up (404); post: the answer to the form.
function server({ types, signupOpen = false, post = answer(200, null) }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, body: options?.body ? JSON.parse(options.body) : null });
    if (url === '/api/setup' && options?.method === 'POST') return post;
    if (url === '/api/setup') return types ? answer(200, { needed: true, types }) : answer(404, null);
    if (url === '/api/signup/plans') return answer(200, { signupOpen });
    if (url === '/api/auth/login') return answer(200, null);
    if (url === '/api/auth/me' && calls.some((c) => c.url === '/api/auth/login')) return answer(200, { email: 'a@b.in', roles: ['admin'] });
    return answer(404, null);
  }));
  return calls;
}

const show = (at) => render(
  <MemoryRouter initialEntries={[at]}>
    <I18nProvider initialLang="en"><AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/setup" element={<ShopSetupPage />} />
        <Route path="/admin/setup" element={<h1>Setup checklist</h1>} />
        <Route path="/admin/licence" element={<h1>Shop licence</h1>} />
      </Routes>
    </AuthProvider></I18nProvider>
  </MemoryRouter>,
);
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('WIN2a first start on a Windows shop PC', () => {
  it('sign in leads to the set-up page, which makes the shop and signs the owner in', async () => {
    const calls = server({ types: ['grocery'] });
    show('/login');
    await screen.findByRole('heading', { name: 'Set up your shop' });
    // Grocery edition: one type, nothing to choose.
    expect(screen.queryByLabelText('What kind of business is it?')).toBeNull();
    type('Business name', 'Shree Kirana');
    type('Your name', 'Asha');
    type('Email (you sign in with it)', ' asha@example.com ');
    type('Mobile number', '98250 12345');
    type('Password', 'Shop#12345');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await screen.findByRole('heading', { name: 'Setup checklist' });
    expect(calls.find((c) => c.url === '/api/setup' && c.body).body).toMatchObject({ restaurantName: 'Shree Kirana', outletType: 'grocery', ownerPhone: '98250 12345', ownerPassword: 'Shop#12345' });
    expect(calls.find((c) => c.url === '/api/auth/login').body.email).toBe('asha@example.com');
  });

  it('the Restaurant edition asks for the type and shows what is wrong next to the field (neg)', async () => {
    server({ types: ['restaurant', 'bakery'], post: answer(400, { errors: { outlettype: ['Choose a known outlet type.'] } }) });
    show('/setup');
    const select = await screen.findByLabelText('What kind of business is it?');
    expect([...select.options].map((o) => o.textContent)).toEqual(['-', 'Restaurant', 'Bakery']);
    // SELF1: without a mobile number there is no free trial, so nothing is sent.
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('Enter your 10-digit mobile number.')).toBeInTheDocument();
    type('Mobile number', '9825012345');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('Choose a known outlet type.')).toBeInTheDocument();
  });

  it('SELF1 without internet the owner lands on the page Licence, where the trial starts later', async () => {
    server({ types: ['grocery'], post: answer(200, { trial: false }) });
    show('/setup');
    await screen.findByRole('heading', { name: 'Set up your shop' });
    for (const [label, value] of [['Business name', 'Shree Kirana'], ['Your name', 'Asha'], ['Email (you sign in with it)', 'asha@example.com'], ['Mobile number', '9825012345'], ['Password', 'Shop#12345']]) type(label, value);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByRole('heading', { name: 'Shop licence' })).toBeInTheDocument();
  });

  it('a POS that is set up, and the cloud, go to sign in (neg)', async () => {
    let calls = server({ types: null });
    show('/setup');
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    cleanup();
    calls = server({ types: ['grocery'], signupOpen: true });
    show('/login');
    await screen.findByText('New business? Start a 30-day free trial');
    await waitFor(() => expect(calls.some((c) => c.url === '/api/signup/plans')).toBe(true));
    expect(calls.some((c) => c.url === '/api/setup')).toBe(false);
  });
});
