// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import OrderDoneButton from './OrderDoneButton';

// DONE1 (Mahesh, 18 Dec 2026): after payment, finish the order from the bill window without printing.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
function mockApi(order, done = () => reply(200, { done: true })) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push(key);
    if (key === 'GET /api/orders/5') return order ? reply(200, order) : reply(404, {});
    if (key === 'POST /api/orders/5/done') return done();
    return reply(404, {});
  }));
  return calls;
}
const open = (props = {}) => render(
  <I18nProvider initialLang="en"><ToastProvider><OrderDoneButton orderId={5} {...props} /></ToastProvider></I18nProvider>,
);

describe('DONE1 OrderDoneButton', () => {
  it('dine-in: Customer left frees the table and closes the window', async () => {
    const calls = mockApi({ id: 5, tableId: 3, status: 'Received', orderType: 'DineIn' });
    const onDone = vi.fn();
    open({ onDone });
    fireEvent.click(await screen.findByRole('button', { name: 'Customer left (free the table)' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain('POST /api/orders/5/done');
    expect(await screen.findByText('The table is free again.')).toBeInTheDocument();
  });

  it('takeaway: Order handed over closes the order', async () => {
    const calls = mockApi({ id: 5, tableId: null, status: 'Preparing', orderType: 'Takeaway' });
    const onDone = vi.fn();
    open({ onDone });
    fireEvent.click(await screen.findByRole('button', { name: 'Order handed over' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain('POST /api/orders/5/done');
  });

  it('negative: a finished takeaway shows no button', async () => {
    const calls = mockApi({ id: 5, tableId: null, status: 'Completed', orderType: 'Takeaway' });
    open();
    await waitFor(() => expect(calls).toContain('GET /api/orders/5'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('negative: the order can not be read, so no button', async () => {
    const calls = mockApi(null);
    open();
    await waitFor(() => expect(calls).toContain('GET /api/orders/5'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('negative: a refusal shows the server message and keeps the window', async () => {
    mockApi({ id: 5, tableId: null, status: 'Received', orderType: 'Takeaway' }, () => reply(409, { message: 'Take the payment first.' }));
    const onDone = vi.fn();
    open({ onDone });
    fireEvent.click(await screen.findByRole('button', { name: 'Order handed over' }));
    expect(await screen.findByText('Take the payment first.')).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });
});
