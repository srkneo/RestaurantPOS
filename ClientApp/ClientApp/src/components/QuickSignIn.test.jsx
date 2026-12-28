// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../AuthContext';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import QuickPinCard from '../admin/QuickPinCard';
import Login from './Login';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const ok = (body) => new Response(JSON.stringify(body ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } });
const refuse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// A small server: quick = the answer of GET /api/auth/quick; answers = method + path → answer. Keeps what was sent.
const serve = ({ quick, signupOpen = false, answers = {} }) => {
  const sent = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method ?? 'GET';
    if (method !== 'GET') sent.push([method, url, options.body ? JSON.parse(options.body) : null]);
    const answer = answers[`${method} ${url}`];
    if (answer) return answer();
    if (url === '/api/auth/quick' && method === 'GET') {
      sent.push(['GET', url]);
      return ok(typeof quick === 'function' ? quick() : quick);
    }
    if (url === '/api/auth/me') return refuse(401, {});
    return ok({ signupOpen, setup: false });
  }));
  return sent;
};

const page = () => render(
  <MemoryRouter initialEntries={['/login']}>
    <I18nProvider><AuthProvider><Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<div>Signed in home</div>} />
    </Routes></AuthProvider></I18nProvider>
  </MemoryRouter>,
);
const two = { available: true, people: [{ key: 'A1', name: 'Asha' }, { key: 'R1', name: 'Ravi' }], mine: false, offer: false };
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('QUICK1 sign in with a PIN on a shop PC', () => {
  it('signs in with the name and the PIN from the number keys', async () => {
    const sent = serve({ quick: two });
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Ravi' }));
    ['4', '8', '9'].forEach(press);
    expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled();
    press('Delete the last digit');
    ['2', '6'].forEach(press);
    press('OK');
    await screen.findByText('Signed in home');
    expect(sent).toContainEqual(['POST', '/api/auth/quick', { key: 'R1', pin: '4826' }]);
  });

  it.each([
    [401, 'wrong-pin', 'The PIN is not right.'],
    [423, 'locked-out', 'Too many wrong tries. Wait 15 minutes, or ask the owner.'],
    [401, 'password-needed', 'Sign in with your password this time.'],
  ])('says why it was refused: %s %s', async (status, code, text) => {
    serve({ quick: { ...two, people: [two.people[0]] }, answers: { 'POST /api/auth/quick': () => refuse(status, { code }) } });
    page();
    const pin = await screen.findByLabelText('Your PIN');
    fireEvent.change(pin, { target: { value: '12ab34567' } });
    expect(pin).toHaveValue('123456');
    press('OK');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(pin).toHaveValue('');
    expect(screen.queryByText('Signed in home')).toBeNull();
    press('Sign in with email and password');
    expect(document.querySelector('input[autocomplete="current-password"]')).toBeInTheDocument();
  });

  const signIn = async () => {
    await waitFor(() => expect(document.querySelector('input[type="password"]')).toBeInTheDocument());
    const [email, password] = document.querySelectorAll('form input');
    fireEvent.change(email, { target: { value: 'Asha@shop.test' } });
    fireEvent.change(password, { target: { value: 'secret' } });
    fireEvent.submit(document.querySelector('form'));
  };

  it('offers a PIN once after the password, and shows why one is refused', async () => {
    let refuseIt = true;
    const sent = serve({
      quick: { available: true, people: [], mine: false, offer: true },
      answers: { 'PUT /api/auth/quick': () => (refuseIt ? refuse(400, { errors: { pin: ['This PIN is too easy. Choose another one.'] } }) : ok()) },
    });
    page();
    await waitFor(() => expect(sent).toHaveLength(1));
    await signIn();
    fireEvent.change(await screen.findByLabelText(/New PIN/), { target: { value: '1234' } });
    press('Save the PIN');
    await screen.findByText('This PIN is too easy. Choose another one.');
    refuseIt = false;
    fireEvent.change(screen.getByLabelText(/New PIN/), { target: { value: '4826' } });
    press('Save the PIN');
    await screen.findByText('Signed in home');
    expect(sent).toContainEqual(['PUT', '/api/auth/quick', { password: 'secret', pin: '4826' }]);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/4826|secret/);
  });

  it('does not ask again after "Not now"', async () => {
    const quick = { available: true, people: [], mine: false, offer: true };
    let sent = serve({ quick });
    page();
    await waitFor(() => expect(sent).toHaveLength(1));
    await signIn();
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await screen.findByText('Signed in home');
    cleanup();
    sent = serve({ quick });
    page();
    await waitFor(() => expect(sent).toHaveLength(1));
    await signIn();
    await screen.findByText('Signed in home');
  });

  it('never asks on the website', async () => {
    const sent = serve({ quick: two, signupOpen: true });
    page();
    await signIn();
    await screen.findByText('Signed in home');
    expect(sent.some(([, url]) => url === '/api/auth/quick')).toBe(false);
  });

  it('sets and removes the PIN under Change password', async () => {
    let mine = false;
    const sent = serve({
      quick: () => ({ available: true, people: [], mine, offer: !mine }),
      answers: { 'PUT /api/auth/quick': () => { mine = true; return ok(); }, 'DELETE /api/auth/quick': () => { mine = false; return ok(); } },
    });
    render(<I18nProvider><ToastProvider><QuickPinCard /></ToastProvider></I18nProvider>);
    fireEvent.change(await screen.findByLabelText(/Current password/i), { target: { value: 'secret' } });
    fireEvent.change(screen.getByLabelText(/New PIN/), { target: { value: '4826' } });
    press('Save the PIN');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the PIN from this device' }));
    await screen.findByLabelText(/New PIN/);
    expect(sent.filter(([m]) => m !== 'GET').map(([m]) => m)).toEqual(['PUT', 'DELETE']);
  });

  it.each([[{ available: false, people: [], mine: false, offer: false }], [{ available: true, people: [], mine: false, offer: false }]])('shows no card where a PIN is not possible: %j', async (quick) => {
    const sent = serve({ quick });
    const { container } = render(<I18nProvider><ToastProvider><QuickPinCard /></ToastProvider></I18nProvider>);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(container.querySelector('section')).toBeNull();
  });
});

describe('LASTMAIL1 the email of the last sign-in on a shop PC', () => {
  const nobody = { available: true, people: [], mine: false, offer: false };
  const signInAs = async (email) => {
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: email } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-1' } });
    press('Sign in');
    await screen.findByText('Signed in home');
  };

  it('fills in the email next time, with the cursor in the password', async () => {
    const sent = serve({ quick: nobody });
    page();
    await waitFor(() => expect(sent).toContainEqual(['GET', '/api/auth/quick']));
    await signInAs('asha@shop.local');
    cleanup();
    page();
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('asha@shop.local'));
    expect(screen.getByLabelText('Password')).toHaveFocus();
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(JSON.stringify({ ...localStorage })).not.toContain('secret-1');
  });

  it('never keeps it on the website (neg)', async () => {
    serve({ quick: { available: false }, signupOpen: true });
    page();
    await signInAs('asha@shop.local');
    cleanup();
    page();
    await screen.findByRole('link', { name: /free trial/i });
    expect(screen.getByLabelText('Email')).toHaveValue('');
  });

  it('does not write over an email that is already typed, and a refused sign-in is not kept (neg)', async () => {
    localStorage.setItem('pos-last-email', 'asha@shop.local');
    let answer;
    const wait = new Promise((done) => { answer = done; });
    serve({ quick: nobody, answers: { 'GET /api/auth/quick': async () => { await wait; return ok(nobody); }, 'POST /api/auth/login': () => refuse(401, {}) } });
    page();
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'ravi@shop.local' } });
    answer();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-one' } });
    press('Sign in');
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Email')).toHaveValue('ravi@shop.local');
    expect(localStorage.getItem('pos-last-email')).toBe('asha@shop.local');
  });

  it('fills it in at once in the Windows app of the online version', async () => {
    vi.stubGlobal('allInOnePos', { platform: 'windows', edition: 'restaurant', version: '3.2.5' });
    serve({ quick: { available: false }, signupOpen: true, answers: { 'GET /api/licence/status': () => ok({ required: false }) } });
    page();
    await signInAs('asha@shop.local');
    cleanup();
    page();
    expect(await screen.findByLabelText('Email')).toHaveValue('asha@shop.local');
    expect(screen.getByLabelText('Password')).toHaveFocus();
    expect(await screen.findByText('Online · needs internet')).toBeInTheDocument();
  });
});
