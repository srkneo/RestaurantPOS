// MOVE1b (Mahesh, 13 Dec 2026): what the Move items dialog offers and sends. The server (MOVE1a) checks everything again.

// The KOT rounds of an order, in order, with how many pieces each has.
export function roundsOf(order) {
  const counts = new Map();
  for (const item of order?.items ?? []) {
    const round = item.round ?? 1;
    counts.set(round, (counts.get(round) ?? 0) + (item.quantity ?? 0));
  }
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([round, count]) => ({ round, count }));
}

// Tables the items can go to: free or running, never the order's own table, and never one whose bill is printed or paid.
export function moveTargets(tables, fromTableId) {
  return (tables ?? []).filter((tb) => tb.id !== fromTableId && ['Free', 'Occupied'].includes(tb.status ?? 'Free'));
}

// A typed quantity, kept between 0 and what the line has.
export function clampQty(value, max) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max ?? 0);
}

// The request for POST /api/orders/{id}/move-items, or null when something is still to be picked.
export function moveBody(order, mode, round, qty, targetTableId) {
  if (!order || !targetTableId) return null;
  if (mode === 'round') {
    if (round == null || !(order.items ?? []).some((i) => (i.round ?? 1) === round)) return null;
    return { targetTableId, version: order.version, round };
  }
  const lines = (order.items ?? [])
    .map((i) => ({ orderItemId: i.id, quantity: clampQty(qty?.[i.id] ?? 0, i.quantity) }))
    .filter((l) => l.quantity > 0);
  if (lines.length === 0) return null;
  return { targetTableId, version: order.version, lines };
}
