// HOLD1 (Mahesh, 13 Dec 2026): orders put aside on this till before they go to the kitchen, so the cashier can take the
// next customer and come back. Kept in this device's storage per business and outlet (works offline), at most 20.
// On resume the prices come from today's menu and a dish that is gone or not available is left out with a note.
export const MAX_HELD = 20;

export const heldKey = (user) => `pos-held:${user?.tenantId ?? 'none'}:${user?.outletId ?? 'none'}`;

export function readHeld(key) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function writeHeld(key, list) {
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

// order: { cart, orderType, table, customerName, customerPhone, deliveryAddress }. Each line keeps the menu price it was
// added at (basePrice), so a changed menu price can be applied on resume to lines with sizes or extras too.
export function holdOrder(key, order, menuItems, now = new Date()) {
  const list = readHeld(key);
  if (!order.cart || order.cart.length === 0) return { ok: false, error: 'empty', list };
  if (list.length >= MAX_HELD) return { ok: false, error: 'full', list };
  const lines = order.cart.map((l) => ({ ...l, basePrice: Number(menuItems.find((i) => i.id === l.id)?.price ?? l.price) }));
  const entry = {
    id: `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    heldAt: now.toISOString(),
    orderType: order.orderType,
    table: order.table ?? '',
    customerName: order.customerName ?? '',
    customerPhone: order.customerPhone ?? '',
    deliveryAddress: order.deliveryAddress ?? '',
    lines,
  };
  const next = [...list, entry];
  if (!writeHeld(key, next)) return { ok: false, error: 'storage', list };
  return { ok: true, list: next, entry };
}

export function removeHeld(key, id) {
  const next = readHeld(key).filter((h) => h.id !== id);
  writeHeld(key, next);
  return next;
}

export const heldItemCount = (held) => held.lines.reduce((sum, l) => sum + Number(l.quantity), 0);
export const heldAmount = (held) => Math.round(held.lines.reduce((sum, l) => sum + Number(l.price) * Number(l.quantity), 0) * 100) / 100;

const round2 = (value) => Math.round(value * 100) / 100;

// The lines to put back, priced from today's menu, and the names of dishes that cannot be added any more.
export function resumeLines(held, menuItems) {
  const lines = [];
  const dropped = [];
  for (const line of held.lines) {
    // OPEN1b: an open item keeps its typed name and price.
    if (line.open) {
      const { basePrice, ...openLine } = line;
      lines.push(openLine);
      continue;
    }
    const item = menuItems.find((i) => i.id === line.id);
    if (!item || item.isAvailable === false) {
      dropped.push(line.name);
      continue;
    }
    const base = Number(item.price);
    const { basePrice, ...rest } = line;
    const price = line.measure ? round2(base * Number(line.measure)) : round2(Number(line.price) + base - Number(basePrice ?? line.price));
    lines.push({ ...rest, price });
  }
  return { lines, dropped };
}
