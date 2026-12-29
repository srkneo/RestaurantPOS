// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe as group, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { availableRoutes, printDocument } from '../print/directPrint';
import PrinterSettingsCard from '../print/PrinterSettingsCard.jsx';
import { qrSvg } from './qr.js';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';

const describe = group.skipIf(!hasSqlite);
let shop;
let paper;
let paired;
beforeEach(async () => {
  shop = await openShop({ qr: qrSvg });
  paper = [];
  paired = [{ name: 'MPT-II', address: 'AA:BB:CC:DD:EE:FF' }];
  window.AioDb = {};
  window.AioPhone = { allowBluetooth: vi.fn(), openBluetooth: vi.fn() };
  window.AioPrinter = { listPaired: () => JSON.stringify(paired), print: vi.fn((address, bytes) => { paper.push(atob(bytes)); return 'ok'; }) };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const { status, body } = shop.call(init?.method ?? 'GET', url, init?.body ? JSON.parse(init.body) : undefined);
    return { ok: status < 300, status, json: async () => body };
  }));
  localStorage.setItem('pos.printer', JSON.stringify({ route: 'app', appPrinter: 'AA:BB:CC:DD:EE:FF' }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); ['AioDb', 'AioPhone', 'AioPrinter'].forEach((k) => delete window[k]); localStorage.clear(); });

describe('printing in the offline app', () => {
  it('prints an unpaid bill with everything on it and the UPI code with the amount', async () => {
    const bill = shop.bill();
    expect(await printDocument({ kind: 'bill', id: bill.id })).toMatchObject({ ok: true, route: 'app' });
    ['Phone Chai', 'INV/26-27/000001', '24AAACC1206D1ZM', 'Masala Chai', 'Vada Pav', '55.00', 'CGST'].forEach((words) => expect(paper[0], words).toContain(words));
    expect(paper[0]).toContain('upi://pay?pa=chai@upi&pn=Chai&am=55.00&cu=INR&tn=INV%2F26-27%2F000001');
    expect(shop.good('GET', `/api/bills/${bill.id}`).printCount).toBe(1);
    await printDocument({ kind: 'bill', id: bill.id });
    expect(paper[1].toUpperCase()).toContain('DUPLICATE');
  });

  it('prints a paid bill without the code, a kitchen slip and a test page', async () => {
    const bill = shop.bill();
    shop.payAll(bill);
    await printDocument({ kind: 'bill', id: bill.id });
    expect(paper[0]).not.toContain('upi://');
    await printDocument({ kind: 'kot', id: bill.orderId });
    expect(paper[1]).toContain('Masala Chai');
    await printDocument({ kind: 'test' });
    expect(paper).toHaveLength(3);
    await printDocument({ kind: 'day' });
    ['Phone Chai', 'INV/26-27/000001', '55.00', 'Vada Pav'].forEach((words) => expect(paper[3], words).toContain(words));
  });

  it('sells quietly without a printer: no slip, no message; a bill says where to choose one', async () => {
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'app' }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const showToast = vi.fn();
    const bill = shop.bill();
    expect(await printDocument({ kind: 'kot', id: bill.orderId, showToast })).toEqual({ ok: true, route: 'none' });
    expect(showToast).not.toHaveBeenCalled();
    expect((await printDocument({ kind: 'bill', id: bill.id, showToast, t: (k) => k })).ok).toBe(false);
    expect(showToast).toHaveBeenCalledWith('No printer chosen in the app. Choose a paired printer.', 'error', { label: 'printer.choose', onClick: expect.any(Function) });
    expect(paper).toEqual([]);
  });

  it('knows by itself when a bill needs Gujarati or Hindi letters', () => {
    const pictures = () => shop.good('GET', '/api/print-settings').picturesOnBill;
    expect(pictures()).toBe(false);
    const dish = shop.dish('મસાલા ચા', 20);
    expect(pictures()).toBe(true);
    shop.call('DELETE', `/api/admin/menu/items/${dish.id}`);
    expect(pictures()).toBe(false);
    const billing = shop.good('GET', '/api/admin/billing-settings');
    shop.good('PUT', '/api/admin/billing-settings', { ...billing, picturesOnBill: true });
    expect([pictures(), shop.good('GET', '/api/admin/billing-settings').picturesOnBill]).toEqual([true, true]);
    shop.good('PUT', '/api/admin/billing-settings', { ...billing, printLanguage: 'gu' });
    expect(pictures()).toBe(true);
  });

  it('offers only its own printer, not the print window of a computer', () => {
    expect(availableRoutes().map((r) => r.name)).toEqual(['app']);
    delete window.AioDb;
    expect(availableRoutes().map((r) => r.name)).toContain('browser');
  });

  it('helps to pair a printer and finds it when the person comes back', async () => {
    paired = [];
    render(<MemoryRouter><I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Bluetooth' }));
    expect(window.AioPhone.allowBluetooth).toHaveBeenCalled();
    expect(window.AioPhone.openBluetooth).toHaveBeenCalledOnce();
    paired = [{ name: 'MPT-II', address: 'AA:BB:CC:DD:EE:FF' }];
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect((await screen.findAllByRole('option', { name: 'MPT-II' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Open Bluetooth' })).toBeNull();
  });
});

describe('the UPI code on the screen', () => {
  it('is there while something is due, and refused after that', () => {
    const bill = shop.bill();
    const url = `/api/bills/${bill.id}/upi-qr.svg?due=55`;
    expect(shop.good('GET', url).svg).toMatch(/^<svg/);
    expect(shop.good('GET', `/api/bills/${bill.id}/qr-texts?origin=x`).upi).toContain('am=55.00');
    shop.payAll(bill);
    expect(shop.call('GET', url)).toEqual({ status: 400, body: { message: 'Nothing is due on this bill.' } });
    expect(shop.good('GET', `/api/bills/${bill.id}/qr-texts`)).toEqual({ upi: null, feedback: null, review: null, billLink: null });
    expect(shop.call('GET', '/api/bills/99/upi-qr.svg').status).toBe(404);
    expect(shop.call('GET', `/api/bills/${bill.id}/upi-qrXsvg`).status).toBe(404);
  });
});
