// OFFA3: is this the offline Android app (the phone itself is the POS), and which pages does it have so far? A page is added here when the
// engine can answer it; until then it is not in the menu.
export const onPhoneAlone = () => typeof window !== 'undefined' && Boolean(window.AioDb);
export const PHONE_PAGES = ['/pos', '/tables', '/reservations', '/orders', '/dues', '/customers', '/day-close', '/expenses', '/reports/day', '/admin/reports', '/admin/analysis', '/printer', '/stock', '/stock/report', '/admin/menu', '/admin/menu/scan', '/admin/offers', '/admin/tables', '/admin/settings', '/admin/store', '/admin/billing', '/admin/staff', '/admin/activity', '/admin/feedback', '/phone/kitchen', '/phone/data', '/phone/licence', '/account/feedback',
  '/retail/billing', '/retail/khata', '/retail/shifts', '/retail/scanner', '/retail/products', '/retail/discounts', '/retail/offers', '/retail/price-rules', '/retail/stock', '/retail/labels', '/retail/purchases', '/retail/expiry', '/retail/wastage', '/retail/returns', '/retail/reports', '/retail/stock-take', '/retail/purchase-orders'];
// OFFA20c: links for guests go to our website; the phone itself has no address.
export const publicSite = () => (onPhoneAlone() ? 'https://vyompos.in' : window.location.origin);
export const phoneHasPage = (to) => PHONE_PAGES.includes(to);
