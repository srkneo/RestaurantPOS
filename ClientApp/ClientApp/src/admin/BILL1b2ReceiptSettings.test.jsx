// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import StorePage from './StorePage';
import BillingSettingsPage from './BillingSettingsPage';

// BILL1b2: the Store page has a Bill header box (2 lines of 48, refused by the server otherwise) and Billing settings
// has the Print the logo on bills and Print a QR for the bill on WhatsApp switches. Older servers without the fields: nothing shown or sent.

const HEADER_LABEL = 'Bill header (under the address)';
const HEADER_MESSAGE = 'The bill header can have at most 2 lines of 48 characters.';

const PROFILE = {
  restaurantName: 'Anand Thali House', outletName: 'Main', address: 'Station Road', phone: null, gstin: null, fssai: null,
  receiptFooter: null, hasLogo: true, receiptHeader: 'Open 8 am to 11 pm',
};

const BILLING = {
  taxMode: 'None', pricesIncludeTax: false, billPrefix: 'INV', upiId: null, upiName: null, paperWidth: 80, printLanguage: 'en',
  logoOnBill: false, billQrOnBill: true,
};

function mockStore({ profile = PROFILE, save } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/admin/store' && options?.method === 'PUT') {
      return save ?? { ok: true, status: 200, json: async () => ({ ...profile, ...JSON.parse(options.body) }) };
    }
    if (options?.method) return { ok: true, status: 204, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => profile };
  }));
  return calls;
}

function mockBilling(current = BILLING) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method === 'PUT') return { ok: true, status: 200, json: async () => JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => current };
  }));
  return calls;
}

const renderStore = (lang = 'en') => render(<I18nProvider initialLang={lang}><ToastProvider><StorePage /></ToastProvider></I18nProvider>);
const renderBilling = () => render(<I18nProvider initialLang="en"><ToastProvider><BillingSettingsPage /></ToastProvider></I18nProvider>);
const storePut = (calls) => calls.find((c) => c.url === '/api/admin/store' && c.options?.method === 'PUT');
const billingPut = (calls) => calls.find((c) => c.options?.method === 'PUT');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BILL1b2 bill header on the Store page', () => {
  it('shows the saved header in a two-line box and saves two lines', async () => {
    const calls = mockStore();
    renderStore();
    const box = await screen.findByLabelText(HEADER_LABEL, {}, { timeout: 5000 });
    expect(box.tagName).toBe('TEXTAREA');
    expect(box).toHaveValue('Open 8 am to 11 pm');
    expect(screen.getByText('Up to 2 lines of 48 characters, for example your timings or Instagram.')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'Open 8 am to 11 pm\nInstagram @anandthali' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Store profile saved.')).toBeInTheDocument();
    expect(JSON.parse(storePut(calls).options.body).receiptHeader).toBe('Open 8 am to 11 pm\nInstagram @anandthali');
  });

  it('an empty box sends an empty header, which clears it', async () => {
    const calls = mockStore();
    renderStore();
    fireEvent.change(await screen.findByLabelText(HEADER_LABEL, {}, { timeout: 5000 }), { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Store profile saved.')).toBeInTheDocument();
    expect(JSON.parse(storePut(calls).options.body).receiptHeader).toBe('');
  });

  it('shows the refusal of a 3-line header under the box (negative)', async () => {
    mockStore({ save: { ok: false, status: 400, json: async () => ({ errors: { receiptHeader: [HEADER_MESSAGE] } }) } });
    renderStore();
    fireEvent.change(await screen.findByLabelText(HEADER_LABEL, {}, { timeout: 5000 }), { target: { value: 'One\nTwo\nThree' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText(HEADER_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText('Store profile saved.')).not.toBeInTheDocument();
  });

  it('an older server without receiptHeader shows no box and sends none (negative)', async () => {
    const { receiptHeader, ...older } = PROFILE;
    const calls = mockStore({ profile: older });
    renderStore();
    expect(await screen.findByDisplayValue('Anand Thali House', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText(HEADER_LABEL)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Store profile saved.')).toBeInTheDocument();
    expect('receiptHeader' in JSON.parse(storePut(calls).options.body)).toBe(false);
    expect(receiptHeader).toBe('Open 8 am to 11 pm');
  });

  it('labels the box in Gujarati', async () => {
    mockStore();
    renderStore('gu');
    expect(await screen.findByLabelText('બિલ હેડર (સરનામા નીચે)', {}, { timeout: 5000 })).toHaveValue('Open 8 am to 11 pm');
  });
});

describe('BILL1b2 logo and WhatsApp bill QR switches in Billing settings', () => {
  it('shows both switches with the saved values and saves the change', async () => {
    const calls = mockBilling();
    renderBilling();
    const logo = await screen.findByLabelText('Print the logo on bills', {}, { timeout: 5000 });
    const qr = screen.getByLabelText('Print a QR for the bill on WhatsApp');
    expect(logo).not.toBeChecked();
    expect(qr).toBeChecked();
    expect(screen.getByText('Upload the logo on the Store profile page. Printers print it in black and white.')).toBeInTheDocument();
    expect(screen.getByText('The customer scans it to get this bill on the phone.')).toBeInTheDocument();
    fireEvent.click(logo);
    fireEvent.click(qr);
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Billing settings saved.')).toBeInTheDocument();
    const body = JSON.parse(billingPut(calls).options.body);
    expect(body.logoOnBill).toBe(true);
    expect(body.billQrOnBill).toBe(false);
    expect(body.billPrefix).toBe('INV');
  });

  it('an older server without the switches shows none and sends none (negative)', async () => {
    const { logoOnBill, billQrOnBill, ...older } = BILLING;
    const calls = mockBilling(older);
    renderBilling();
    expect(await screen.findByLabelText('Bill number prefix', {}, { timeout: 5000 })).toHaveValue('INV');
    expect(screen.queryByLabelText('Print the logo on bills')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Print a QR for the bill on WhatsApp')).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Billing settings saved.')).toBeInTheDocument();
    const body = JSON.parse(billingPut(calls).options.body);
    expect('logoOnBill' in body).toBe(false);
    expect('billQrOnBill' in body).toBe(false);
    expect(logoOnBill || billQrOnBill).toBe(true);
  });
});
