import retailCss from './retail.css?raw';
import { autoPrintAllowed, claimBillAutoPrint } from '../print/autoPrint';
import { directPrinter, printReceiptElement } from '../print/directPrint';
import { billCopies } from '../print/kotPrinter';

// The browser print window with only the receipt in it.
export function openPrintWindow() {
  document.body.classList.add('retail-printing');
  try {
    window.print();
  } finally {
    document.body.classList.remove('retail-printing');
  }
}

// GROCUI4 and G02b: the receipt's width class follows the paper of this device.
export function receiptClass(element, widthMm) {
  const base = element.className.split(/\s+/).filter((c) => c && c !== 'retail-receipt-58' && c !== 'retail-receipt-72');
  if (widthMm === 58 || widthMm === 72) base.push(`retail-receipt-${widthMm}`);
  return base.join(' ');
}

// WIN1b: prints the receipt on the page (bill, credit note, shift report): straight to this device's printer when it has
// one, like a food bill, else through the print window as before.
// bill: it is a customer's bill, so it prints as many copies as this device is set to (PRN8).
export async function printRetailReceipt({ showToast, t, bill = false }) {
  const element = document.querySelector('.retail-receipt');
  const { route, setting } = directPrinter();
  if (!element || !route) {
    openPrintWindow();
    return;
  }
  await printReceiptElement({
    element, css: retailCss, classFor: (widthMm) => receiptClass(element, widthMm), openWindow: openPrintWindow, showToast, t, copies: bill ? billCopies(setting) : 1,
  });
}

// "Print the bill as soon as it is paid" (Printer on this device) for the grocery counter: once for each bill.
export function autoPrintRetailBill(bill, roles, options) {
  if (!bill || !autoPrintAllowed('bill', roles) || !directPrinter().route) return;
  if (claimBillAutoPrint(`retail-${bill.id ?? bill.number}`)) printRetailReceipt({ ...options, bill: true });
}
