// BOGO1b (Mahesh, 13 Dec 2026): buy one get one, counted like the server (Modules/Billing/BuyOneGetOne.cs).
// Lines of the same marked dish and the same size count together; half of them, rounded down, is free.
// Weighed, open and complimentary lines never count. The bill itself is always worked out by the server.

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
