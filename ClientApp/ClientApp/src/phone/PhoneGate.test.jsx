// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import PhoneGate from './PhoneGate.jsx';
import { proofOf } from './pin.js';

const SALT = 'ab'.repeat(16);
let state;
let calls;
let answer;
beforeEach(() => {
  calls = [];
  state = { setUp: false, locked: false, salt: null, shop: 'Asha Tea', waitSeconds: 0, moved: false };
  answer = () => { state = { ...state, setUp: true, locked: false }; return [200, { ok: true }]; };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (!init) return { ok: true, json: async () => state };
    const body = JSON.parse(init.body);
    calls.push([init.method, url, body]);
    const [status, result] = await answer(body);
    return { ok: status < 300, status, json: async () => result };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.AioPhone; localStorage.clear(); });

const show = () => render(<PhoneGate><p>The POS</p></PhoneGate>);
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
async function fillIn(more = {}) {
  show();
  await screen.findByText('Your POS on this phone');
  type('Name of your business', 'Asha Tea');
  press('Tea and coffee stall');
  type('Mobile number', more.mobile ?? '98250 12345');
  type('Choose a PIN', '2468');
  type('Type the PIN again', more.again ?? '2468');
  press('Start selling');
}

describe('the start of the offline app', () => {
  it('sets the shop up once and opens the POS, and the PIN itself is never sent', async () => {
    await fillIn();
    expect(await screen.findByText('The POS')).toBeInTheDocument();
    const [[method, url, body]] = calls;
    expect([method, url]).toEqual(['POST', '/api/phone/setup']);
    expect(body).toMatchObject({ name: 'Asha Tea', type: 'tea-stall', mobile: '9825012345', sample: true });
    expect(body.proof).toBe(await proofOf('2468', body.salt));
    expect(JSON.stringify(body)).not.toContain('"2468"');
  });

  it.each([[{ again: '2469' }, 'The two PINs are not the same.'], [{ mobile: '12345' }, 'Enter a 10-digit mobile number.']])('stops at %j', async (more, message) => {
    await fillIn(more);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(calls).toEqual([]);
  });

  it('shows what the phone answers when it refuses', async () => {
    answer = () => [400, { message: 'Enter the name of your business.' }];
    await fillIn();
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the name of your business.');
    expect(screen.queryByText('The POS')).toBeNull();
  });

  it('asks for the PIN, says when it is wrong, and opens with the right one', async () => {
    state = { ...state, setUp: true, locked: true, salt: SALT };
    const right = await proofOf('2468', SALT);
    answer = ({ proof }) => { if (proof !== right) return [403, { code: 'wrong-pin', waitSeconds: 0 }]; state = { ...state, locked: false }; return [200, {}]; };
    show();
    expect(await screen.findByRole('heading', { name: 'Asha Tea' })).toBeInTheDocument();
    expect(screen.queryByText('The POS')).toBeNull();
    type('Enter your PIN', '1111');
    press('Open');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong PIN. Try again.');
    type('Enter your PIN', '24a68');
    press('Open');
    expect(await screen.findByText('The POS')).toBeInTheDocument();
  });

  it('counts the waiting time down after too many wrong PINs', async () => {
    state = { ...state, setUp: true, locked: true, salt: SALT, waitSeconds: 1 };
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('Wait 1 seconds.');
    type('Enter your PIN', '2468');
    expect(screen.getByRole('button', { name: 'Open' })).toBeDisabled();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Open' })).toBeEnabled(), { timeout: 4000 });
  });

  it('locks again after Sign out', async () => {
    state = { ...state, setUp: true, salt: SALT };
    show();
    await screen.findByText('The POS');
    state = { ...state, locked: true };
    act(() => { window.dispatchEvent(new Event('phone-locked')); });
    expect(await screen.findByLabelText('Enter your PIN')).toBeInTheDocument();
    expect(screen.queryByText('The POS')).toBeNull();
    window.history.replaceState(null, '', '/login');
    type('Enter your PIN', '2468');
    press('Open');
    expect(await screen.findByText('The POS')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('helps an owner who forgot the PIN, but only after the lock of the phone', async () => {
    state = { ...state, setUp: true, locked: true, salt: SALT };
    window.AioPhone = { confirmOwner: vi.fn(() => 'nolock') };
    show();
    await screen.findByLabelText('Enter your PIN');
    press('I forgot the PIN');
    expect(await screen.findByRole('alert')).toHaveTextContent('no screen lock');
    window.AioPhone.confirmOwner.mockReturnValue('asking');
    press('I forgot the PIN');
    expect(screen.queryByText('Choose a new PIN')).toBeNull();
    act(() => { window.dispatchEvent(new Event('phone-owner-confirmed')); });
    await screen.findByText('Choose a new PIN');
    type('Choose a PIN', '1357');
    type('Type the PIN again', '1357');
    press('Save');
    expect(await screen.findByText('The POS')).toBeInTheDocument();
    expect(calls[0].slice(0, 2)).toEqual(['PUT', '/api/phone/pin']);
  });

  const finger = (detail) => act(async () => { window.dispatchEvent(new CustomEvent('phone-finger', { detail })); });
  it('asks for the finger by itself when the app starts, and opens the POS', async () => {
    state = { ...state, setUp: true, locked: true, salt: SALT, finger: true };
    window.AioPhone = { confirmOwner: vi.fn(), fingerReady: () => true, askFinger: vi.fn() };
    show();
    await screen.findByLabelText('Enter your PIN');
    expect(window.AioPhone.askFinger.mock.calls).toEqual([['Open with fingerprint', 'Use the PIN']]);
    await finger('cancel');
    expect(screen.queryByRole('alert')).toBeNull();
    await finger('many');
    expect(screen.getByRole('alert')).toHaveTextContent('Use your PIN.');
    expect(calls).toEqual([]);
    press('Open with fingerprint');
    expect(screen.queryByRole('alert')).toBeNull();
    await finger('ok');
    expect(await screen.findByText('The POS')).toBeInTheDocument();
    expect(calls.map((c) => c.slice(0, 2))).toEqual([['POST', '/api/phone/finger']]);
  });

  it('does not ask by itself right after Sign out, and says when the phone refuses (negative)', async () => {
    state = { ...state, setUp: true, salt: SALT, finger: true };
    window.AioPhone = { fingerReady: () => true, askFinger: vi.fn() };
    show();
    await screen.findByText('The POS');
    state = { ...state, locked: true };
    act(() => { window.dispatchEvent(new Event('phone-locked')); });
    await screen.findByRole('button', { name: 'Open with fingerprint' });
    expect(window.AioPhone.askFinger).not.toHaveBeenCalled();
    answer = () => [403, { code: 'no-finger' }];
    await finger('ok');
    expect(await screen.findByRole('alert')).toHaveTextContent('Use your PIN.');
    expect(screen.queryByText('The POS')).toBeNull();
  });

  it.each([['the owner switched it off', { finger: false }, { fingerReady: () => true }], ['no finger is saved in this phone', { finger: true }, { fingerReady: () => false }], ['the app is an older one', { finger: true }, {}]])('shows only the PIN when %s', async (_, more, bridge) => {
    state = { ...state, setUp: true, locked: true, salt: SALT, ...more };
    window.AioPhone = { askFinger: vi.fn(), ...bridge };
    show();
    await screen.findByLabelText('Enter your PIN');
    expect(screen.queryByRole('button', { name: 'Open with fingerprint' })).toBeNull();
    expect(window.AioPhone.askFinger).not.toHaveBeenCalled();
  });
});
