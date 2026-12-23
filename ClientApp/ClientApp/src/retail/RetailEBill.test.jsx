// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailEBill from './RetailEBill';

// P6-03b (Mahesh, 15 Dec 2026): sending the paid bill by WhatsApp or SMS from the counter.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BILL = { billNo: 'INV/26-27/5', number: 5, paidAt: null, total: 50, discount: 0, saving: 6, cash: 50, change: 0, upi: 0, khata: 0, lines: [{ name: 'Salt 1 kg', quantity: 2, total: 50 }] };
const STORE = { shopName: 'Shree Kirana' };
const show = (phone) => render(<I18nProvider initialLang="en"><RetailEBill bill={BILL} store={STORE} phone={phone} /></I18nProvider>);

describe('E-bill', () => {
  it('builds the WhatsApp and SMS links once a mobile number is typed', () => {
    show('');
    expect(screen.getByRole('button', { name: 'Send on WhatsApp' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Customer mobile for the e-bill'), { target: { value: '98250 11111' } });
    const wa = screen.getByRole('link', { name: 'Send on WhatsApp' });
    expect(wa.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/919825011111\?text=Shree%20Kirana%0ABill%20INV%2F26-27%2F5/);
    expect(decodeURIComponent(wa.getAttribute('href'))).toContain('Salt 1 kg × 2 = ₹50.00');
    expect(wa).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'Send by SMS' }).getAttribute('href')).toMatch(/^sms:\+919825011111\?body=/);
    expect(screen.getByText('Optional. The number is not saved.')).toBeInTheDocument();
  });

  it('fills in a khata customer number', () => {
    show('9825022222');
    expect(screen.getByLabelText('Customer mobile for the e-bill')).toHaveValue('9825022222');
    expect(screen.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href')).toContain('wa.me/919825022222');
  });

  it('asks for a 10-digit number and gives no link for a bad one (negative)', () => {
    show('');
    fireEvent.change(screen.getByLabelText('Customer mobile for the e-bill'), { target: { value: '12345' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Type a 10-digit mobile number.');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send by SMS' })).toBeDisabled();
  });

  it('EBILL1: puts the link of the paid bill in both messages', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ token: 'tok-1' }) }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('location', new URL('https://vyompos.in/retail/billing'));
    render(<I18nProvider initialLang="en"><RetailEBill bill={{ ...BILL, id: 31 }} store={STORE} phone="9825022222" /></I18nProvider>);
    await waitFor(() => expect(decodeURIComponent(screen.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href'))).toContain('See your bill: https://vyompos.in/bill/shop/tok-1'));
    expect(fetchMock).toHaveBeenCalledWith('/api/retail/sales/31/link');
    const sms = decodeURIComponent(screen.getByRole('link', { name: 'Send by SMS' }).getAttribute('href'));
    expect(sms).toContain('https://vyompos.in/bill/shop/tok-1');
    expect(sms).not.toContain('Salt 1 kg');
  });

  it('EBILL1: without the link the items stay in the message (negative)', async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetchMock);
    render(<I18nProvider initialLang="en"><RetailEBill bill={{ ...BILL, id: 31 }} store={STORE} phone="9825022222" /></I18nProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(decodeURIComponent(screen.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href'))).toContain('Salt 1 kg × 2 = ₹50.00');
  });
});
