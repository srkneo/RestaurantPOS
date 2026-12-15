// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SplitSharesPanel, { percentList, sharesTotal } from './SplitSharesPanel';

// SPLIT2b (Mahesh, 13 Dec 2026): split the bill equally or by percent; pay each share in cash or UPI; print a share slip.
const BILL = { id: 9, invoiceNumber: 'INV-24-0009', amountDue: 500, version: 3, store: { restaurantName: 'Anand Thali' } };
const THREE = { shares: [{ number: 1, of: 3, percent: null, amount: 167 }, { number: 2, of: 3, percent: null, amount: 167 }, { number: 3, of: 3, percent: null, amount: 166 }] };

function stub(payment = { ok: true, status: 200, json: async () => ({ ...BILL, version: 4, status: 'Unpaid' }) }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (url.startsWith('/api/bills/9/shares?parts=3')) return { ok: true, json: async () => THREE };
    if (url.startsWith('/api/bills/9/shares?percents=60,40')) return { ok: true, json: async () => ({ shares: [{ number: 1, of: 2, percent: 60, amount: 300 }, { number: 2, of: 2, percent: 40, amount: 200 }] }) };
    if (url === '/api/bills/9/payments') return payment;
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

function renderPanel(props = {}) {
  return render(<I18nProvider initialLang="en"><ToastProvider><SplitSharesPanel bill={BILL} busy={false} {...props} /></ToastProvider></I18nProvider>);
}

async function openEqual(n) {
  fireEvent.click(screen.getByTestId('bill-split'));
  fireEvent.change(screen.getByLabelText('Number of people'), { target: { value: String(n) } });
  fireEvent.click(screen.getByTestId('split-show'));
}

const shownTotal = () => Array.from(document.querySelectorAll('[data-amount]')).reduce((a, el) => a + Number(el.getAttribute('data-amount')), 0);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('percentList and sharesTotal', () => {
  it('reads whole percents adding to 100', () => {
    expect(percentList('60,40')).toEqual({ list: [60, 40] });
    expect(percentList(' 50 , 25 ,25 ')).toEqual({ list: [50, 25, 25] });
    expect(sharesTotal(THREE.shares)).toBe(500);
  });

  it('refuses bad percents (negative)', () => {
    expect(percentList('60,30')).toEqual({ error: 'split.percentNot100', sum: 90 });
    expect(percentList('60,abc').error).toBe('split.percentBad');
    expect(percentList('60.5,39.5').error).toBe('split.percentBad');
    expect(percentList('100,0').error).toBe('split.percentBad');
    expect(percentList('100').error).toBe('split.percentCount');
    expect(percentList('').error).toBe('split.percentBad');
    expect(percentList(Array(11).fill('9').join(',')).error).toBe('split.percentCount');
  });
});

describe('Split bill panel', () => {
  it('shows three shares that add up to what is due', async () => {
    stub();
    renderPanel();
    await openEqual(3);
    expect(await screen.findByText('Share 1 of 3: ₹167.00')).toBeInTheDocument();
    expect(shownTotal()).toBe(500);
    expect(screen.getByTestId('split-total')).toHaveTextContent('500.00');
  });

  it('by percent shows the percent of each share', async () => {
    stub();
    renderPanel();
    fireEvent.click(screen.getByTestId('bill-split'));
    fireEvent.click(screen.getByRole('button', { name: 'By percent' }));
    fireEvent.change(screen.getByLabelText('Percents (like 60,40)'), { target: { value: '60,40' } });
    fireEvent.click(screen.getByTestId('split-show'));
    expect(await screen.findByText('Share 1 of 2 (60%): ₹300.00')).toBeInTheDocument();
    expect(shownTotal()).toBe(500);
  });

  it('percents not adding to 100 and a bad number of people show an error and ask the server nothing (negative)', async () => {
    const calls = stub();
    renderPanel();
    fireEvent.click(screen.getByTestId('bill-split'));
    fireEvent.change(screen.getByLabelText('Number of people'), { target: { value: '21' } });
    fireEvent.click(screen.getByTestId('split-show'));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose 2 to 20 people.');
    fireEvent.click(screen.getByRole('button', { name: 'By percent' }));
    fireEvent.change(screen.getByLabelText('Percents (like 60,40)'), { target: { value: '60,30' } });
    fireEvent.click(screen.getByTestId('split-show'));
    expect(screen.getByRole('alert')).toHaveTextContent('The percents add up to 90, not 100.');
    expect(calls).toHaveLength(0);
  });

  it('pays one share by UPI with the bill version and marks it paid', async () => {
    const calls = stub();
    const onPaid = vi.fn();
    renderPanel({ onPaid });
    await openEqual(3);
    fireEvent.click(await screen.findByTestId('split-upi-2'));
    await waitFor(() => expect(onPaid).toHaveBeenCalled());
    const body = JSON.parse(calls.find((c) => c.url === '/api/bills/9/payments').options.body);
    expect(body).toEqual({ method: 'Upi', amount: 167, tendered: null, reference: null, version: 3 });
    expect(screen.getByTestId('split-share-2')).toHaveTextContent('Paid');
    expect(screen.queryByTestId('split-cash-2')).toBeNull();
    expect(screen.getByTestId('split-cash-1')).toBeInTheDocument();
  });

  it('a bill changed on another screen reloads and the share stays unpaid (negative)', async () => {
    stub({ ok: false, status: 409, json: async () => ({ message: 'changed' }) });
    const onConflict = vi.fn();
    const onPaid = vi.fn();
    renderPanel({ onConflict, onPaid });
    await openEqual(3);
    fireEvent.click(await screen.findByTestId('split-cash-1'));
    await waitFor(() => expect(onConflict).toHaveBeenCalled());
    expect(onPaid).not.toHaveBeenCalled();
    expect(screen.getByTestId('split-cash-1')).toBeInTheDocument();
  });

  it('a refused split shows the server message (negative)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ message: 'Each share must be at least 1 rupee. Use fewer shares.' }) })));
    renderPanel();
    await openEqual(3);
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 1 rupee');
  });

  it('prints a share slip that says it is not a tax invoice', async () => {
    stub();
    const doc = { html: '', write(h) { this.html += h; }, close: vi.fn() };
    const win = { document: doc, focus: vi.fn(), print: vi.fn() };
    vi.stubGlobal('open', vi.fn(() => win));
    renderPanel();
    await openEqual(3);
    fireEvent.click(await screen.findByTestId('split-slip-2'));
    expect(doc.html).toContain('Share 2 of 3 of bill INV-24-0009');
    expect(doc.html).toContain('Not a tax invoice');
    expect(doc.html).toContain('Anand Thali');
    expect(win.print).toHaveBeenCalled();
  });

  it('a blocked slip window shows a message (negative)', async () => {
    stub();
    vi.stubGlobal('open', vi.fn(() => null));
    renderPanel();
    await openEqual(3);
    fireEvent.click(await screen.findByTestId('split-slip-1'));
    expect(screen.getByRole('alert')).toHaveTextContent('Allow pop-ups');
  });
});
