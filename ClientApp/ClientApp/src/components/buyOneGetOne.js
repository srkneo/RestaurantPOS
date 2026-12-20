// BOGO1b/BOGO2 (Mahesh, 13 & 20 Dec 2026): buy one get one, counted like the server (Modules/Billing/BuyOneGetOne.cs).
// Lines of the same marked dish and the same size count together; half of them, rounded down, is free.
// Weighed, open and complimentary lines never count. The bill itself is always worked out by the server.

const paise = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Ids of the dishes the owner marked Buy 1 Get 1, from the POS menu (/api/menuitems).
export function bogoIds(menu) {
  return new Set(Array.isArray(menu) ? menu.filter((m) => m?.buyOneGetOne).map((m) => m.id) : []);
}

// Free pieces on an order (its items as /api/orders/{id} gives them).
export function bogoFreeCount(items, ids) {
  const groups = new Map();
  for (const line of Array.isArray(items) ? items : []) {
    if (!ids?.has(line.menuItemId) || line.isOpenItem || line.complimentary || line.measure != null || !(line.quantity > 0)) continue;
    const key = `${line.menuItemId}:${line.variantId ?? ''}`;
    groups.set(key, (groups.get(key) ?? 0) + line.quantity);
  }
  let free = 0;
  for (const quantity of groups.values()) free += Math.floor(quantity / 2);
  return free;
}

// BOGO2: per-line and total Buy 1 Get 1 discount on the POS cart, matching Modules/Billing/BuyOneGetOne.cs.
// Only the dish or size base price is free; add-ons and choices stay charged.
export function bogoCartOffers(cart, menu) {
  const lineOffers = new Map();
  const byId = new Map();
  for (const m of Array.isArray(menu) ? menu : []) {
    if (m?.buyOneGetOne && m.id != null) byId.set(m.id, m);
  }
  if (byId.size === 0) return { lineOffers, totalDiscount: 0, totalFree: 0 };

  const groups = new Map();
  for (const line of Array.isArray(cart) ? cart : []) {
    if (!line || line.open || line.isOpenItem || line.complimentary || line.measure != null || !(line.quantity > 0)) continue;
    if (!byId.has(line.id)) continue;
    const key = `${line.id}:${line.variantId ?? ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }

  let totalDiscount = 0;
  let totalFree = 0;
  for (const lines of groups.values()) {
    let free = Math.floor(lines.reduce((sum, l) => sum + l.quantity, 0) / 2);
    for (const line of lines) {
      if (free <= 0) break;
      const item = byId.get(line.id);
      const take = Math.min(free, line.quantity);
      const variant = line.variantId != null && Array.isArray(item.variants)
        ? item.variants.find((v) => v.id === line.variantId)
        : null;
      const basePrice = variant ? Number(variant.price) : Number(item.price);
      const unitPrice = Number(line.price);
      const piece = Math.min(basePrice, unitPrice);
      const amount = Math.min(paise(take * piece), paise(line.quantity * unitPrice));
      if (amount > 0) {
        lineOffers.set(line.key, { freeCount: take, amount });
        totalDiscount = paise(totalDiscount + amount);
        totalFree += take;
      }
      free -= take;
    }
  }
  return { lineOffers, totalDiscount, totalFree };
}
