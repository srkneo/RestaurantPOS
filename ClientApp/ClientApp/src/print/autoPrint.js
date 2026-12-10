import { getPrinter } from './printerSetting';

// PRN5b: auto-print is a setting of this device, only for a direct printer (never the browser print window),
// and only for the till roles; waiter and kitchen logins never auto-print.
const AUTO_PRINT_ROLES = ['cashier', 'manager', 'admin'];
const autoPrintedBills = new Set();

export function autoPrintAllowed(kind, roles) {
  const setting = getPrinter();
  if (!setting.route || setting.route === 'browser') return false;
  if (!(roles ?? []).some((r) => AUTO_PRINT_ROLES.includes(r))) return false;
  if (kind === 'bill') return setting.autoPrintBill === true;
  if (kind === 'kot') return setting.autoPrintKot === true;
  return false;
}

// Once per bill while the page is open: re-opening a paid bill never prints it again.
export function claimBillAutoPrint(billId) {
  if (billId == null || autoPrintedBills.has(billId)) return false;
  autoPrintedBills.add(billId);
  return true;
}

export function forgetAutoPrints() {
  autoPrintedBills.clear();
}
