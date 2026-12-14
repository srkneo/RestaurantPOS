// OPEN1b (Mahesh, 13 Dec 2026): a line with a typed name and price on the POS (an "open item").
// The server checks everything again (OPEN1a); these checks only give a quick message on the till.
export const OPEN_NAME_MAX = 60;
export const DEFAULT_OPEN_MAX = 2000;
export const OPEN_QTY_MAX = 99;

// Owner, manager and cashier may add one; a waiter never.
export const canAddOpenItem = (roles = []) => ['admin', 'manager', 'cashier'].some((r) => roles.includes(r));

// A cashier needs a manager PIN; the owner and a manager do not.
export const needsOpenPin = (roles = []) => roles.includes('cashier') && !roles.includes('admin') && !roles.includes('manager');

export const openMax = (settings) => {
  const max = Number(settings?.openItemMaxPrice);
  return Number.isFinite(max) && max > 0 ? max : DEFAULT_OPEN_MAX;
};

// Returns null when fine, else { key, values } for the message.
export function checkOpenItem({ name, price, quantity }, max) {
  const trimmed = String(name ?? '').trim();
  if (!trimmed || trimmed.length > OPEN_NAME_MAX) return { key: 'openItem.badName' };
  const amount = Number(String(price ?? '').trim());
  if (String(price ?? '').trim() === '' || !Number.isFinite(amount) || amount <= 0 || amount > max) return { key: 'openItem.badPrice', values: { max } };
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > OPEN_QTY_MAX) return { key: 'openItem.badQty', values: { max: OPEN_QTY_MAX } };
  return null;
}

export function openCartLine({ name, price, quantity }, now = Date.now()) {
  return {
    key: `open-${now}-${Math.random().toString(36).slice(2, 8)}`, id: 0, open: true,
    name: String(name).trim(), price: Math.round(Number(price) * 100) / 100, quantity: Number(quantity),
    note: '', variantId: null, addOnIds: [], choiceIds: [], options: null,
  };
}

// What the server gets for an open line.
export const openOrderLine = (line) => ({
  menuItemId: 0, quantity: line.quantity, note: line.note?.trim() || null, openName: line.name, openPrice: line.price,
});

export const hasOpenLines = (cart = []) => cart.some((l) => l.open);
