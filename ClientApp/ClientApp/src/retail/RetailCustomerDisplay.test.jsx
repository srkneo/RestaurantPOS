// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailCustomerDisplay from './RetailCustomerDisplay';
import { installFakeChannel } from '../test/fakeChannel';

// P6-03b (Mahesh, 15 Dec 2026): the screen that faces the customer follows the counter.
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mockStore() {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ shopName: 'Shree Kirana', upiReady: true }) })));
}
const show = () => render(<I18nProvider initialLang="en"><RetailCustomerDisplay /></I18nProvider>);
// Long enough for a message to go there and back on a busy computer.
const tick = () => act(() => new Promise((r) => setTimeout(r, 60)));

describe('Customer screen', () => {
  it('asks the counter for the bill, then shows items, total and saving', async () => {
    const fake = installFakeChannel(vi);
    const counter = fake.other();
    mockStore();
    show();
    expect(await screen.findByText('Welcome')).toBeInTheDocument();
    expect(await screen.findByText('Shree Kirana')).toBeInTheDocument();
    await tick();
    expect(counter.received).toEqual([{ type: 'hello' }]);

    counter.send({ type: 'bill', shop: 'Shree Kirana', count: 2, total: 116, saving: 9, discount: 0, lines: [
      { id: 2, name: 'Salt 1 kg', localName: 'મીઠું', unit: 'pack', quantity: 2, amount: 50 },
      { id: 5, name: 'Sugar', localName: null, unit: 'kg', quantity: 1.5, amount: 66 },
    ] });
    await tick();
    expect(screen.getByTestId('retail-display-line-2')).toHaveTextContent('Salt 1 kgમીઠું2₹50.00');
    expect(screen.getByTestId('retail-display-line-5')).toHaveTextContent('1.5 kg');
    expect(screen.getByTestId('retail-display-line-5')).toHaveClass('retail-display-latest');
    expect(screen.getByTestId('retail-display-total')).toHaveTextContent('₹116.00');
    expect(screen.getByText('You save ₹9.00 on MRP')).toBeInTheDocument();
  });

  it('FULLSCR1 the button goes to the full screen and back; a refused full screen changes nothing', async () => {
    installFakeChannel(vi);
    mockStore();
    let element = null;
    const change = (to) => { element = to; act(() => { document.dispatchEvent(new Event('fullscreenchange')); }); };
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
    const enter = vi.fn(async () => { throw new Error('not allowed'); });
    const leave = vi.fn(async () => {});
    document.documentElement.requestFullscreen = enter;
    document.exitFullscreen = leave;
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Full screen' }));
    await tick();
    expect(enter).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
    change(document.documentElement);
    fireEvent.click(screen.getByRole('button', { name: 'Leave full screen' }));
    expect(leave).toHaveBeenCalledTimes(1);
    // Esc: the browser leaves by itself and the button follows.
    change(null);
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
    delete document.fullscreenElement;
    delete document.documentElement.requestFullscreen;
    delete document.exitFullscreen;
  });

  it('shows the UPI QR for the UPI part, then thanks with the change', async () => {
    const fake = installFakeChannel(vi);
    const counter = fake.other();
    mockStore();
    show();
    await tick();
    counter.send({ type: 'pay', shop: 'S', total: 116, upi: 100 });
    await tick();
    expect(screen.getByRole('img', { name: 'UPI QR code to pay ₹100.00' })).toHaveAttribute('src', '/api/retail/store/upi-qr.svg?amount=100.00');
    expect(screen.getByText('Check the shop name in your UPI app before you pay.')).toBeInTheDocument();

    counter.send({ type: 'pay', shop: 'S', total: 116, upi: 0 });
    await tick();
    // Negative: all cash, no QR.
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    counter.send({ type: 'paid', shop: 'S', billNo: 'INV/26-27/5', total: 116, change: 4, saving: 9 });
    await tick();
    expect(screen.getByText('Thank you!')).toBeInTheDocument();
    expect(screen.getByTestId('retail-display-paid')).toHaveTextContent('Paid ₹116.00 · Bill INV/26-27/5');
    expect(screen.getByTestId('retail-display-change')).toHaveTextContent('Your change: ₹4.00');
  });

  it('goes back to welcome some time after the thank-you', async () => {
    const fake = installFakeChannel(vi);
    const counter = fake.other();
    mockStore();
    show();
    await tick();
    vi.useFakeTimers();
    counter.send({ type: 'paid', shop: 'S', billNo: '5', total: 10, change: 0, saving: 0 });
    await act(async () => { vi.advanceTimersByTime(10); });
    expect(screen.getByText('Thank you!')).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(20_000); });
    expect(screen.getByText('Welcome')).toBeInTheDocument();
  });

  it('says so when the browser cannot follow the counter (negative)', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    mockStore();
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent("This browser can't follow the counter.");
  });
});
