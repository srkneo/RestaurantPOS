// CUST1b: puts a guest's earlier order into the POS cart at today's prices.
// Lines the server flagged (sold out, no longer on the menu, typed open items) are left out and counted.
const MAX_QTY = 99;

export function splitReorder(lines) {
  const list = Array.isArray(lines) ? lines : [];
  return { use: list.filter((l) => l.available), skipped: list.filter((l) => !l.available).length };
}

// keyOf(id, variantId, addOnIds, choiceIds) is the POS line key, so a dish already in the cart gets more of it.
export function mergeReorder(cart, lines, keyOf) {
  let next = [...cart];
  for (const l of lines) {
    const quantity = Math.max(1, Math.min(MAX_QTY, Number(l.quantity) || 1));
    if (l.measure) {
      // Weighed dishes (250 g of paneer) are always their own line, like on the POS.
      const price = Math.round(Number(l.price) * Number(l.measure) * 100) / 100;
      next.push({ key: `${l.menuItemId}-w-${next.length}-${Math.random()}`, id: l.menuItemId, name: l.name, price, measure: Number(l.measure),
        quantity, note: l.note || '', variantId: null, addOnIds: [], choiceIds: [], options: null });
      continue;
    }
    const key = keyOf(l.menuItemId, l.variantId, l.addOnIds, l.choiceIds);
    const found = next.find((x) => x.key === key);
    if (found) {
      next = next.map((x) => (x.key === key ? { ...x, quantity: Math.min(MAX_QTY, x.quantity + quantity) } : x));
    } else {
      next.push({ key, id: l.menuItemId, name: l.name, price: Number(l.price), quantity, note: l.note || '',
        variantId: l.variantId ?? null, addOnIds: l.addOnIds ?? [], choiceIds: l.choiceIds ?? [], options: null });
    }
  }
  return next;
}

// The last 10 digits of an Indian mobile, or null while fewer than 10 digits are typed.
export function lookupMobile(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}
