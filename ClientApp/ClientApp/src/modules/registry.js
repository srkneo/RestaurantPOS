import { lazy } from 'react';
import { POS_ROLES, CAPTAIN_ROLES, KITCHEN_ROLES, MENU_ROLES, STOCK_ROLES } from './roles';

// M5: the screens that belong to a module that can be switched off per plan (a capability).
// Each page is a separate bundle: the browser downloads it only when someone opens the page and the capability is on.
// route.label is the menu entry (a translation key); a route without a label has no menu entry of its own.
export const MODULES = [
  {
    id: 'reservations',
    capability: 'reservations',
    routes: [
      { path: '/reservations', roles: CAPTAIN_ROLES, label: 'nav.reservations', load: () => import('../components/ReservationsPage') },
    ],
  },
  {
    id: 'loyalty',
    capability: 'loyalty',
    routes: [
      { path: '/customers', roles: POS_ROLES, label: 'nav.customers', load: () => import('../components/CustomersPage') },
    ],
  },
  {
    id: 'expenses',
    capability: 'expenses',
    routes: [
      { path: '/expenses', roles: POS_ROLES, label: 'nav.expenses', load: () => import('../components/ExpensesPage') },
    ],
  },
  {
    id: 'kitchen-screen',
    capability: 'kitchen-screen',
    routes: [
      { path: '/kitchen', roles: KITCHEN_ROLES, label: 'nav.kitchen', load: () => import('../components/KitchenDisplay') },
    ],
  },
  {
    id: 'tokens',
    capability: 'tokens',
    routes: [
      { path: '/tokens', roles: KITCHEN_ROLES, label: 'nav.tokens', load: () => import('../components/TokenDisplay') },
    ],
  },
  {
    id: 'stock',
    capability: 'stock',
    routes: [
      { path: '/stock', roles: STOCK_ROLES, label: 'nav.stock', load: () => import('../components/StockPage') },
      { path: '/stock/report', roles: MENU_ROLES, load: () => import('../components/StockReportPage') },
    ],
  },
  {
    id: 'tables',
    capability: 'tables',
    routes: [
      { path: '/admin/tables', roles: MENU_ROLES, label: 'nav.tables', load: () => import('../admin/TablesPage') },
      // TBL1 (Mahesh, 13 Dec 2026): all tables by floor or section; waiters use it too, to open a table on the POS.
      { path: '/tables', roles: CAPTAIN_ROLES, label: 'nav.tableView', load: () => import('../components/TableViewPage') },
    ],
  },
  {
    id: 'qr-ordering',
    capability: 'qr-ordering',
    routes: [
      { path: '/admin/tables/qr', roles: MENU_ROLES, load: () => import('../admin/QrSheetPage') },
    ],
  },
  {
    id: 'feedback',
    capability: 'feedback',
    routes: [
      { path: '/admin/feedback', roles: MENU_ROLES, label: 'nav.feedback', load: () => import('../admin/FeedbackListPage') },
    ],
  },
  {
    // CPN1b1: coupon codes and customer group discounts.
    id: 'offers',
    capability: 'offers',
    routes: [
      { path: '/admin/offers', roles: MENU_ROLES, label: 'nav.offers', load: () => import('../admin/OffersPage') },
    ],
  },
  {
    // DUE1b: guests who pay later, and collecting their dues.
    id: 'dues',
    capability: 'due',
    routes: [
      { path: '/dues', roles: POS_ROLES, label: 'nav.dues', load: () => import('../components/DuesPage') },
    ],
  },
  {
    // RTL02: grocery billing (kirana and supermarket), its own products with barcodes, MRP and HSN.
    id: 'retail',
    capability: 'retail',
    routes: [
      { path: '/retail/products', roles: MENU_ROLES, label: 'nav.retailProducts', load: () => import('../retail/RetailProductsPage') },
      { path: '/retail/billing', roles: POS_ROLES, label: 'nav.retailBilling', load: () => import('../retail/RetailBillingPage') },
      { path: '/retail/discounts', roles: MENU_ROLES, label: 'nav.retailDiscounts', load: () => import('../retail/RetailDiscountsPage') },
      { path: '/retail/stock', roles: MENU_ROLES, label: 'nav.retailStock', load: () => import('../retail/RetailStockPage') },
      // P7-03b: wastage, the goods written off by reason with their value at cost.
      { path: '/retail/wastage', roles: MENU_ROLES, label: 'nav.retailWastage', load: () => import('../retail/RetailWastagePage') },
      { path: '/retail/expiry', roles: MENU_ROLES, label: 'nav.retailExpiry', load: () => import('../retail/RetailExpiryPage') },
      { path: '/retail/purchases', roles: MENU_ROLES, label: 'nav.retailPurchases', load: () => import('../retail/RetailPurchasesPage') },
      // P7-01b: purchase orders, shared with the supplier and received as supplier bills.
      { path: '/retail/purchase-orders', roles: MENU_ROLES, label: 'nav.retailPurchaseOrders', load: () => import('../retail/RetailPurchaseOrdersPage') },
      { path: '/retail/returns', roles: MENU_ROLES, label: 'nav.retailReturns', load: () => import('../retail/RetailReturnsPage') },
      { path: '/retail/khata', roles: POS_ROLES, label: 'nav.retailKhata', load: () => import('../retail/RetailKhataPage') },
      { path: '/retail/reports', roles: MENU_ROLES, label: 'nav.retailReports', load: () => import('../retail/RetailReportsPage') },
      { path: '/retail/labels', roles: MENU_ROLES, label: 'nav.retailLabels', load: () => import('../retail/RetailLabelsPage') },
      { path: '/retail/offers', roles: MENU_ROLES, label: 'nav.retailOffers', load: () => import('../retail/RetailOffersPage') },
      // P6-05b: the owner's price rules by product, category or brand.
      { path: '/retail/price-rules', roles: MENU_ROLES, label: 'nav.retailPriceRules', load: () => import('../retail/RetailPriceRulesPage') },
      { path: '/retail/shifts', roles: POS_ROLES, label: 'nav.retailShifts', load: () => import('../retail/RetailShiftsPage') },
      // P7-02b: stock take with a handheld scanner; cashiers count, the owner or manager posts.
      { path: '/retail/stock-take', roles: POS_ROLES, label: 'nav.retailStockTake', load: () => import('../retail/RetailStockTakePage') },
      // SCAN1: how to connect a barcode scanner, and a test that says what is wrong with it.
      { path: '/retail/scanner', roles: POS_ROLES, label: 'nav.retailScanner', load: () => import('../retail/RetailScannerPage') },
      // P6-03b: the customer screen, opened from the counter in a second window (no menu, header or footer).
      { path: '/retail/display', roles: POS_ROLES, label: 'nav.retailDisplay', load: () => import('../retail/RetailCustomerDisplay') },
    ],
  },
];

// Every module route with its module and capability.
export const MODULE_ROUTES = MODULES.flatMap((m) => m.routes.map((r) => ({ ...r, module: m.id, capability: m.capability })));

const pages = new Map();

// One lazy component per route, made once, so React keeps the page when the app re-renders.
export function lazyPage(route) {
  if (!pages.has(route.path)) pages.set(route.path, lazy(route.load));
  return pages.get(route.path);
}

export function moduleRoute(path) {
  return MODULE_ROUTES.find((r) => r.path === path);
}

// The menu entry of a module route for this user, or false (unknown path, no menu entry, or not their role).
// The menu itself still hides it when the capability is off (NavGroup and capabilityFor).
export function navItem(path, can, t) {
  const route = moduleRoute(path);
  if (!route || !route.label || !can(route.roles)) return false;
  return { to: route.path, label: t(route.label) };
}
