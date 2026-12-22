import { lineTotal } from './retailBill';

// P6-03b (Mahesh, 15 Dec 2026): the customer screen. The counter opens /retail/display in a second window (the screen
// that faces the customer, on the same computer) and sends it the bill as it changes. Both windows talk over a
// BroadcastChannel, so nothing goes through the server; a browser without one simply shows no customer screen.

export const DISPLAY_CHANNEL = 'retail-customer-display';
const MAX_LINES = 200;

// A channel with send(message) and close(), or null when the browser has no BroadcastChannel.
export function openDisplayChannel(onMessage) {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    const channel = new BroadcastChannel(DISPLAY_CHANNEL);
    if (onMessage) channel.onmessage = (event) => onMessage(event.data);
    return {
      send: (message) => {
        try {
          channel.postMessage(message);
        } catch {
          // A closed channel: the customer screen is gone.
        }
      },
      close: () => channel.close(),
    };
  } catch {
    return null;
  }
}

const quantityOf = (line) => Number(line.quantity);

// The bill being scanned: newest item last, with what each comes to and the total.
export function billMessage(lines, totals, shop) {
  return {
    type: 'bill',
    shop: shop ?? '',
    lines: lines.slice(-MAX_LINES).map((line) => ({
      id: line.productId,
      name: line.name,
      localName: line.localName ?? null,
      unit: line.unit,
      quantity: quantityOf(line),
      amount: lineTotal(line),
    })),
    count: lines.length,
    total: Number(totals.total),
    saving: Number(totals.saving),
    discount: Number(totals.discount ?? 0),
  };
}

// The pay window is open: the total, and the UPI part when the shop has a UPI ID (the screen then shows a QR).
export function payMessage(shop, total, upiText, upiReady) {
  const upi = Number(String(upiText ?? '').trim() || 0);
  return { type: 'pay', shop: shop ?? '', total: Number(total), upi: upiReady && upi > 0 && Number.isFinite(upi) ? Math.round(upi * 100) / 100 : 0 };
}

// The bill is saved.
export function paidMessage(shop, bill) {
  return {
    type: 'paid',
    shop: shop ?? '',
    billNo: bill.billNo ?? (bill.number != null ? String(bill.number) : ''),
    total: Number(bill.total),
    change: Number(bill.change ?? 0),
    saving: Number(bill.saving ?? 0),
  };
}

export const idleMessage = (shop) => ({ type: 'idle', shop: shop ?? '' });

// The QR picture of a UPI payment for the amount (the server builds the upi:// link from the shop's UPI ID).
export const upiQrUrl = (amount) => `/api/retail/store/upi-qr.svg?amount=${Number(amount).toFixed(2)}`;

// Quantity as the customer reads it: 1.5 kg, 2 (pieces and packs).
export const quantityText = (line) => (line.unit === 'kg' || line.unit === 'litre' ? `${Number(line.quantity)} ${line.unit}` : String(Number(line.quantity)));
