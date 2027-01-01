// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailKhataRemind, { reminderText } from './RetailKhataRemind';
import PublicKhataPage from './PublicKhataPage';

const RAMESH = { id: 3, name: 'Ramesh Patel', phone: '9825012345', balance: 150 };
const REMINDER = { token: 'tok-3', shop: 'Shree Kirana', balance: 150, upiId: 'shree@okaxis' };

function answer(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push(key);
    const [status, body] = routes[key] ?? [404, {}];
    return { ok: status < 300, status, json: async () => body };
  }));
  return calls;
}
const show = (node) => render(<I18nProvider initialLang="en">{node}</I18nProvider>);
const words = (key, vars = {}) => `${key} ${Object.values(vars).join(' ')}`.trim();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('KHR1: khata reminder', () => {
  it('has the link when a phone outside can open it, else the UPI ID', () => {
    expect(reminderText('Ramesh', REMINDER, words, 'https://vyompos.in')).toContain('https://vyompos.in/bill/khata/tok-3');
    const inside = reminderText('Ramesh', REMINDER, words, null);
    expect(inside).not.toContain('/bill/khata');
    expect(inside).toContain('shree@okaxis');
    expect(reminderText('Ramesh', { ...REMINDER, token: null }, words, 'https://phone.test')).toBe(inside);
    expect(reminderText('Ramesh', { ...REMINDER, upiId: null }, words, null)).not.toContain('remind.upi');
  });

  it('opens the message, which can be changed, and writes down the day', async () => {
    const calls = answer({ 'GET /api/retail/khata/customers/3/reminder': [200, REMINDER], 'POST /api/retail/khata/customers/3/reminded': [200, { customerId: 3, at: '2026-12-23T08:00:00Z' }] });
    const onReminded = vi.fn();
    show(<RetailKhataRemind row={RAMESH} at="2026-12-01T08:00:00Z" onReminded={onReminded} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remind Ramesh Patel' }));
    const box = await screen.findByLabelText('Message');
    expect(box.value).toContain('Namaste Ramesh Patel, a small reminder from Shree Kirana: ₹150.00 is due on your khata.');
    expect(screen.getByText(/Reminded last on 1 Dec 2026/)).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'Please pay by Sunday' } });
    const link = screen.getByRole('link', { name: 'Send on WhatsApp' });
    expect(link).toHaveAttribute('href', 'https://wa.me/919825012345?text=Please%20pay%20by%20Sunday');
    fireEvent.click(link);
    await waitFor(() => expect(onReminded).toHaveBeenCalledWith(3, '2026-12-23T08:00:00Z'));
    expect(calls.at(-1)).toBe('POST /api/retail/khata/customers/3/reminded');
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
  });

  it('needs a mobile number and shows why there is nothing to remind (negative)', async () => {
    answer({ 'GET /api/retail/khata/customers/3/reminder': [200, REMINDER] });
    show(<RetailKhataRemind row={{ ...RAMESH, phone: null }} onReminded={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remind Ramesh Patel' }));
    expect(await screen.findByRole('button', { name: 'Send on WhatsApp' })).toBeDisabled();
    cleanup();
    answer({ 'GET /api/retail/khata/customers/3/reminder': [400, { message: 'Ramesh Patel owes nothing.' }] });
    show(<RetailKhataRemind row={RAMESH} onReminded={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remind Ramesh Patel' }));
    expect(await screen.findByText('Ramesh Patel owes nothing.')).toBeInTheDocument();
  });
});

describe('KHR1: the khata behind the link', () => {
  const open = () => render(<MemoryRouter initialEntries={['/bill/khata/tok-3']}><I18nProvider initialLang="en"><Routes><Route path="/bill/khata/:token" element={<PublicKhataPage />} /></Routes></I18nProvider></MemoryRouter>);
  const KHATA = { shop: 'Shree Kirana', phone: '0265 2345678', name: 'Ramesh Patel', balance: 150, upiLink: 'upi://pay?pa=shree@okaxis&am=150.00', lines: [{ kind: 'payment', amount: 50, saleNumber: null, at: '2026-12-20T08:00:00Z' }, { kind: 'bill', amount: 200, saleNumber: 7, at: '2026-12-10T08:00:00Z' }] };

  it('shows what is owed, the entries and pay by UPI', async () => {
    answer({ 'GET /api/public/khata/tok-3': [200, KHATA] });
    open();
    expect(await screen.findByTestId('public-khata-owes')).toHaveTextContent('₹150.00');
    expect(screen.getByRole('link', { name: 'Pay by UPI' })).toHaveAttribute('href', KHATA.upiLink);
    expect(screen.getByRole('img', { name: 'UPI QR code to pay ₹150.00' })).toHaveAttribute('src', '/api/public/khata/tok-3/upi-qr.svg');
    expect(screen.getByText('Bill 7')).toBeInTheDocument();
  });

  it('says when nothing is due, and when the link is wrong (negative)', async () => {
    answer({ 'GET /api/public/khata/tok-3': [200, { ...KHATA, balance: 0, upiLink: null }] });
    open();
    expect(await screen.findByText('Ramesh Patel, nothing is due on your khata. Thank you.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Pay by UPI' })).not.toBeInTheDocument();
    cleanup();
    answer({});
    open();
    expect(await screen.findByText('This khata link does not work any more.')).toBeInTheDocument();
  });
});
