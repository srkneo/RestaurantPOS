// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from './ToastContext';
import PaymentFix from './PaymentFix';
import RetailPaymentFix from '../retail/RetailPaymentFix';

// PAYFIX1 (owner, 24 Dec 2026): Cash that was UPI, or the other way round.
const auth = vi.hoisted(() => ({ value: { user: { roles: ['cashier'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { roles: ['cashier'] } };
});
const show = (node) => render(<I18nProvider initialLang="en"><ToastProvider>{node}</ToastProvider></I18nProvider>);

describe('PAYFIX1 change how a bill was paid', () => {
  it('asks a cashier for the manager PIN and keeps the window open with the message', async () => {
    const save = vi.fn().mockResolvedValueOnce('Wrong manager PIN.').mockResolvedValueOnce('');
    show(<PaymentFix amount={533} to="Upi" save={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change to UPI' }));
    const dialog = screen.getByRole('dialog', { name: 'Change to UPI' });
    expect(dialog).toHaveTextContent('₹533.00 was taken as Cash. Change it to UPI?');
    const go = () => fireEvent.click(within(dialog).getByRole('button', { name: 'Change to UPI' }));
    go();
    expect(within(dialog).getByText('Enter the manager PIN.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('Manager PIN'), { target: { value: '9999' } });
    go();
    expect(await within(dialog).findByText('Wrong manager PIN.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Manager PIN'), { target: { value: '4321' } });
    go();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(save).toHaveBeenLastCalledWith('4321');
  });

  it('a manager needs no PIN; a grocery bill sends the side that is right and shows the changed bill', async () => {
    auth.value = { user: { roles: ['manager'] } };
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => { calls.push([url, options.headers, options.body]); return { ok: true, status: 200, json: async () => ({ id: 7, cash: 0, upi: 289, change: 0 }) }; }));
    const changed = vi.fn();
    show(<RetailPaymentFix bill={{ id: 7, cash: 500, change: 211, upi: 0 }} onChanged={changed} />);
    expect(screen.getByTestId('retail-paid-how')).toHaveTextContent('Cash ₹289.00');
    fireEvent.click(screen.getByRole('button', { name: 'Change to UPI' }));
    expect(screen.queryByLabelText('Manager PIN')).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Change to UPI' }));
    await waitFor(() => expect(changed).toHaveBeenCalledWith({ id: 7, cash: 0, upi: 289, change: 0 }));
    expect(calls[0][0]).toBe('/api/retail/sales/7/payment');
    expect(calls[0][1]).not.toHaveProperty('X-Manager-Pin');
    expect(calls[0][2]).toBe('{"to":"upi"}');
  });

  it('a bill all on khata has nothing to change (negative)', () => {
    show(<RetailPaymentFix bill={{ id: 7, cash: 0, change: 0, upi: 0, khata: 289 }} onChanged={() => {}} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
