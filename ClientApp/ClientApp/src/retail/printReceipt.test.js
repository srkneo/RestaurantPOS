// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { forgetAutoPrints } from '../print/autoPrint';
import { directPrinter, printReceiptElement } from '../print/directPrint';
import { setPrinter } from '../print/printerSetting';
import { autoPrintRetailBill, printRetailReceipt, receiptClass } from './printReceipt';

vi.mock('../print/directPrint', () => ({ directPrinter: vi.fn(), printReceiptElement: vi.fn(async () => ({ ok: true })) }));

const options = { showToast: vi.fn(), t: (k) => k };

beforeEach(() => {
  localStorage.clear();
  forgetAutoPrints();
  vi.clearAllMocks();
  window.print = vi.fn();
  document.body.innerHTML = '<div class="retail-receipt retail-receipt-72">Bill</div>';
  directPrinter.mockReturnValue({ route: { send: vi.fn() } });
});
afterEach(() => { document.body.innerHTML = ''; });

describe('WIN1b grocery receipts on a direct printer', () => {
  it('go straight to the printer; without one the print window opens at once, as before', async () => {
    await printRetailReceipt(options);
    expect(printReceiptElement).toHaveBeenCalledTimes(1);
    expect(printReceiptElement.mock.calls[0][0].classFor(58)).toBe('retail-receipt retail-receipt-58');
    expect(window.print).not.toHaveBeenCalled();
    directPrinter.mockReturnValue({ route: null });
    window.print = vi.fn(() => expect(document.body).toHaveProperty('className', 'retail-printing'));
    printRetailReceipt(options);
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(document.body.className).toBe('');
    expect(printReceiptElement).toHaveBeenCalledTimes(1);
  });

  it('use the width class of the paper and keep the other classes', () => {
    const el = { className: 'retail-receipt retail-shift-report retail-receipt-58' };
    expect(receiptClass(el, 80)).toBe('retail-receipt retail-shift-report');
    expect(receiptClass(el, 72)).toBe('retail-receipt retail-shift-report retail-receipt-72');
  });

  it('print by themselves once for each paid bill, only when this device asks for it (neg)', () => {
    const bill = { id: 5 };
    autoPrintRetailBill(bill, ['cashier'], options);
    expect(printReceiptElement).not.toHaveBeenCalled();
    setPrinter({ route: 'windows-app', windowsPrinter: 'RP', autoPrintBill: true });
    autoPrintRetailBill(null, ['cashier'], options);
    autoPrintRetailBill(bill, ['waiter'], options);
    expect(printReceiptElement).not.toHaveBeenCalled();
    autoPrintRetailBill(bill, ['cashier'], options);
    autoPrintRetailBill(bill, ['cashier'], options);
    expect(printReceiptElement).toHaveBeenCalledTimes(1);
    autoPrintRetailBill({ id: 6 }, ['cashier'], options);
    expect(printReceiptElement).toHaveBeenCalledTimes(2);
    // The chosen way is not there (another browser): never a print window by itself.
    directPrinter.mockReturnValue({ route: null });
    autoPrintRetailBill({ id: 7 }, ['cashier'], options);
    expect(window.print).not.toHaveBeenCalled();
  });
});
