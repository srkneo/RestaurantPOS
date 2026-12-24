// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// QTY1: the quantity on an order line can be typed.
const MENU = [{ id: 3, name: 'Fries', price: 3, category: 'Sides', isVeg: true }];

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/menuitems') return { ok: true, json: async () => MENU };
    if (url === '/api/tables') return { ok: true, json: async () => [{ id: 1, tableNumber: '1' }] };
    if (url === '/api/orders') return { ok: true, status: 200, json: async () => ({ message: 'Order placed', orderId: 1, tokenNumber: 7 }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

function renderPos() {
  render(
    <MemoryRouter initialEntries={['/pos']}>
      <I18nProvider>
        <ToastProvider>
          <Routes><Route path="/pos" element={<POSMenu />} /></Routes>
        </ToastProvider>
      </I18nProvider>
    </MemoryRouter>,
  );
}

async function addFries() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add Fries' }));
}

const typeQty = (value, key = 'Enter') => {
  fireEvent.click(screen.getByRole('button', { name: /Type quantity of Fries/ }));
  const box = screen.getByRole('textbox', { name: 'Quantity of Fries' });
  fireEvent.change(box, { target: { value } });
  if (key === 'blur') fireEvent.blur(box); else fireEvent.keyDown(box, { key });
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('QTY1 type the quantity', () => {
  it('typing 50 sets the line to 50 and the order sends 50', async () => {
    const calls = mockApi();
    renderPos();
    await addFries();
    typeQty('50');
    expect(screen.getByRole('button', { name: 'Type quantity of Fries, now 50' })).toHaveTextContent('50');
    expect(screen.getByText('Total, 50 items')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Table'));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tables' })).getByRole('button', { name: 'Table 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Order placed. Token 7')).toBeInTheDocument();
    const body = JSON.parse(calls.filter((c) => c.options?.method === 'POST').at(-1).options.body);
    expect(body.items[0].quantity).toBe(50);
  });

  it('leaving the box also saves the typed quantity', async () => {
    mockApi();
    renderPos();
    await addFries();
    typeQty('12', 'blur');
    expect(screen.getByRole('button', { name: 'Type quantity of Fries, now 12' })).toHaveAttribute('title', 'Type quantity of Fries, now 12');
  });

  it('Escape keeps the old quantity', async () => {
    mockApi();
    renderPos();
    await addFries();
    typeQty('40', 'Escape');
    expect(screen.getByRole('button', { name: 'Type quantity of Fries, now 1' })).toBeInTheDocument();
  });

  it('empty or 0 keeps the old quantity and never removes the line', async () => {
    mockApi();
    renderPos();
    await addFries();
    typeQty('');
    expect(screen.getByRole('button', { name: 'Type quantity of Fries, now 1' })).toBeInTheDocument();
    typeQty('0');
    expect(screen.getByRole('button', { name: 'Type quantity of Fries, now 1' })).toBeInTheDocument();
  });

  it('letters are dropped as they are typed', async () => {
    mockApi();
    renderPos();
    await addFries();
    fireEvent.click(screen.getByRole('button', { name: /Type quantity of Fries/ }));
    const box = screen.getByRole('textbox', { name: 'Quantity of Fries' });
    fireEvent.change(box, { target: { value: '2a5' } });
    expect(box).toHaveValue('25');
  });

  it('more than the limit becomes the limit and says so', async () => {
    mockApi();
    renderPos();
    await addFries();
    typeQty('500');
    expect(screen.getByRole('button', { name: 'Type quantity of Fries, now 99' })).toBeInTheDocument();
    expect(await screen.findByText('The most you can add of one item is 99.')).toBeInTheDocument();
  });

  it('+ and − still work after typing', async () => {
    mockApi();
    renderPos();
    await addFries();
    typeQty('50');
    fireEvent.click(screen.getByRole('button', { name: 'One more Fries' }));
    fireEvent.click(screen.getByRole('button', { name: 'One more Fries' }));
    fireEvent.click(screen.getByRole('button', { name: 'One less Fries' }));
    expect(screen.getByRole('button', { name: 'Type quantity of Fries, now 51' })).toBeInTheDocument();
  });
});
