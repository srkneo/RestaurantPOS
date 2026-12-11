// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider, translate } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';
import { billWhatsAppUrl } from './billShare';

// GST1a2: Customer GST details on the bill window, and Billed to on the WhatsApp bill.
const UNPAID = {
  id: 9,
  orderId: 4,
  invoiceNumber: 'INV/26-27/000009',
  status: 'Unpaid',
  taxMode: 'Regular',
  total: 1050,
  discount: 0,
  amountPaid: 0,
  amountDue: 1050,
  version: 3,
  payments: [],
  store: { restaurantName: 'Anand Thali', gstin: '24AAACC1206D1ZM' },
  lines: [{ itemName: 'Thali', quantity: 5, amount: 1050 }],
  customerName: null,
  buyerGstin: null,
  buyerAddress: null,
  sac: null,
  needsBuyerDetails: false,
};

function mockApi(bill = UNPAID) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, body });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'x@test.local', roles: ['cashier'] }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: false }) };
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) };
    if (key === 'GET /api/orders/4/bill') return { ok: true, status: 200, json: async () => bill };
    if (key === 'PUT /api/bills/9/buyer') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ...bill, version: bill.version + 1, buyerGstin: body.gstin, customerName: body.name, buyerAddress: body.address,
          sac: body.gstin ? '996331' : null, needsBuyerDetails: false,
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderDialog = () => render(
  <I18nProvider initialLang="en">
    <AuthProvider>
      <ToastProvider>
        <BillDialog orderId={4} onClose={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>
);

const enT = (key, vars) => translate('en', key, vars);
const whatsAppText = (bill) => decodeURIComponent(billWhatsAppUrl(bill, enT).split('?text=')[1]);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GST1a2 customer GST details on the bill window', () => {
  it('saves the GSTIN in capital letters with the name, address and bill version', async () => {
    const calls = mockApi();
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Customer GST details' }, { timeout: 3000 }));
    fireEvent.change(screen.getByLabelText('Customer GSTIN'), { target: { value: '24aaacc1206d1zm' } });
    fireEvent.change(screen.getByLabelText('Customer or company name'), { target: { value: 'Shah Traders' } });
    fireEvent.change(screen.getByLabelText('Customer address'), { target: { value: '12 Station Road, Anand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save GST details' }));

    expect(await screen.findByText('Billed to: Shah Traders', {}, { timeout: 3000 })).toBeInTheDocument();
    const put = calls.find((c) => c.key === 'PUT /api/bills/9/buyer');
    expect(put.body).toEqual({ gstin: '24AAACC1206D1ZM', name: 'Shah Traders', address: '12 Station Road, Anand', version: 3 });
  });

  it('stops a wrong GSTIN on the screen without calling the server (negative)', async () => {
    const calls = mockApi();
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Customer GST details' }, { timeout: 3000 }));
    fireEvent.change(screen.getByLabelText('Customer GSTIN'), { target: { value: '24ABC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save GST details' }));

    expect(await screen.findByText('Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'PUT /api/bills/9/buyer')).toBe(false);
  });

  it('asks for the name and address when a GSTIN is typed without them (negative)', async () => {
    const calls = mockApi();
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Customer GST details' }, { timeout: 3000 }));
    fireEvent.change(screen.getByLabelText('Customer GSTIN'), { target: { value: '24AAACC1206D1ZM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save GST details' }));

    expect(await screen.findByText("A bill with the customer's GSTIN needs their name and address.")).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'PUT /api/bills/9/buyer')).toBe(false);
  });

  it('opens the form with the Rs 50,000 message when the bill needs the name and address', async () => {
    mockApi({ ...UNPAID, total: 52500, amountDue: 52500, needsBuyerDetails: true });
    renderDialog();
    expect(await screen.findByText(/Bills of Rs 50,000 or more/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Customer address')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('has no form on a paid bill and shows who it was billed to', async () => {
    mockApi({
      ...UNPAID, status: 'Paid', amountPaid: 1050, amountDue: 0,
      customerName: 'Shah Traders', buyerGstin: '24AAACC1206D1ZM', buyerAddress: 'Anand', sac: '996331',
    });
    renderDialog();
    expect(await screen.findByText('Billed to: Shah Traders', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Customer GST details' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    expect(screen.queryByLabelText('Customer GSTIN')).toBeNull();
  });
});

describe('GST1a2 Billed to on the WhatsApp bill', () => {
  it('names the customer, address, GSTIN and SAC 996331', () => {
    const text = whatsAppText({
      ...UNPAID, customerName: 'Shah Traders', buyerAddress: '12 Station Road, Anand', buyerGstin: '24AAACC1206D1ZM', sac: '996331',
    });
    expect(text).toContain('Billed to: Shah Traders, 12 Station Road, Anand');
    expect(text).toContain('Customer GSTIN 24AAACC1206D1ZM · SAC 996331');
  });

  it('leaves Billed to out of a bill without customer GST details', () => {
    const text = whatsAppText(UNPAID);
    expect(text).not.toContain('Billed to');
    expect(text).not.toContain('SAC');
  });
});
