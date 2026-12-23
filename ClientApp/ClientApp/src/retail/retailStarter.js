// P6-06b (Mahesh, 15 Dec 2026): helpers for the starter products and the price sheet on Grocery products.

// The 15 groups of the server's starter list (RetailStarterCatalog); each has a label in English, Gujarati and Hindi.
export const STARTER_GROUPS = ['staples', 'dal', 'oil', 'spices', 'dryfruits', 'breakfast', 'snacks', 'instant', 'drinks',
  'dairy', 'personal', 'home', 'baby', 'stationery', 'pooja'];

// The group's name in the chosen language; a group the screen doesn't know yet shows the server's English name.
export function starterGroupLabel(t, group) {
  return STARTER_GROUPS.includes(group.key) ? t(`retail.starter.group.${group.key}`) : group.name;
}

// waiting=true: only the products that are not on sale yet.
export function priceSheetUrl(waiting) {
  return waiting ? '/api/retail/products/price-sheet.csv?waiting=true' : '/api/retail/products/price-sheet.csv';
}

// The server's answer to a refused upload: a message, the bad rows (at most 20) and how many more there are.
export function uploadProblem(body, fallback) {
  return {
    message: (body && body.message) || fallback,
    rows: Array.isArray(body?.rows) ? body.rows.filter((r) => typeof r === 'string') : [],
    more: Number(body?.more) > 0 ? Number(body.more) : 0,
  };
}
