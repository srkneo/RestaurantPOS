// @vitest-environment jsdom
import React, { Suspense } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { CapabilityProvider, ROUTE_CAPABILITIES, capabilityFor } from '../CapabilityContext';
import RequireCapability from '../components/RequireCapability';
import { MODULES, MODULE_ROUTES, lazyPage, moduleRoute, navItem } from './registry';
import { CAPTAIN_ROLES, KITCHEN_ROLES, MENU_ROLES, POS_ROLES, STOCK_ROLES } from './roles';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));
const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

const owner = { email: 'owner@pos.local', roles: ['admin'] };
const OFF = 'This feature is not in your plan. Ask your provider to switch it on.';
const t = (key) => `T:${key}`;

// The pages that must be separate bundles (M5). AppRouter may not import them directly.
const PAGES = ['ReservationsPage', 'CustomersPage', 'ExpensesPage', 'KitchenDisplay', 'TokenDisplay', 'StockPage', 'StockReportPage', 'TablesPage', 'QrSheetPage', 'FeedbackListPage', 'TableViewPage'];

function stubCapabilities(keys) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ capabilities: keys }) })));
}

function renderPage(route, keys) {
  auth.value = { user: owner };
  stubCapabilities(keys);
  const Page = lazyPage(route);
  return render(
    <I18nProvider initialLang="en">
      <CapabilityProvider>
        <RequireCapability capability={route.capability}>
          <Suspense fallback={<span>Loading page</span>}><Page /></Suspense>
        </RequireCapability>
      </CapabilityProvider>
    </I18nProvider>,
  );
}

let fakeCount = 0;
function fakeRoute(capability = 'stock') {
  fakeCount += 1;
  const load = vi.fn(() => Promise.resolve({ default: () => <div>Loaded fake page</div> }));
  return { path: `/fake-${fakeCount}`, roles: MENU_ROLES, capability, load };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

describe('Module registry (M5)', () => {
  it('every module has an id, a capability and at least one route', () => {
    for (const m of MODULES) {
      expect(m.id).toMatch(/^[a-z-]+$/);
      expect(m.capability).toMatch(/^[a-z-]+$/);
      expect(m.routes.length).toBeGreaterThan(0);
    }
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(MODULES.length);
  });

  it('every route has a path, roles and a loader, and no path is used twice', () => {
    for (const r of MODULE_ROUTES) {
      expect(r.path.startsWith('/')).toBe(true);
      expect(r.roles.length).toBeGreaterThan(0);
      expect(typeof r.load).toBe('function');
    }
    const paths = MODULE_ROUTES.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('keeps the roles each page had before M5', () => {
    const roles = Object.fromEntries(MODULE_ROUTES.map((r) => [r.path, r.roles]));
    expect(roles).toEqual({
      '/reservations': CAPTAIN_ROLES,
      '/customers': POS_ROLES,
      '/expenses': POS_ROLES,
      '/kitchen': KITCHEN_ROLES,
      '/tokens': KITCHEN_ROLES,
      '/stock': STOCK_ROLES,
      '/stock/report': MENU_ROLES,
      '/admin/tables': MENU_ROLES,
      '/tables': CAPTAIN_ROLES,
      '/admin/tables/qr': MENU_ROLES,
      '/admin/feedback': MENU_ROLES,
      '/admin/offers': MENU_ROLES,
      '/dues': POS_ROLES,
      '/retail/products': MENU_ROLES,
      '/retail/billing': POS_ROLES,
      '/retail/discounts': MENU_ROLES,
      '/retail/stock': MENU_ROLES,
      '/retail/wastage': MENU_ROLES,
      '/retail/expiry': MENU_ROLES,
      '/retail/purchases': MENU_ROLES,
      '/retail/purchase-orders': MENU_ROLES,
      '/retail/returns': MENU_ROLES,
      '/retail/khata': POS_ROLES,
      '/retail/reports': MENU_ROLES,
      '/retail/labels': MENU_ROLES,
      '/retail/offers': MENU_ROLES,
      '/retail/price-rules': MENU_ROLES,
      '/retail/shifts': POS_ROLES,
      '/retail/stock-take': POS_ROLES,
      '/retail/scanner': POS_ROLES,
      '/retail/display': POS_ROLES,
    });
  });

  it.each(MODULE_ROUTES.map((r) => [r.path, r.capability]))('capabilityFor(%s) gives the module capability %s', (path, key) => {
    expect(capabilityFor(path)).toBe(key);
    expect(capabilityFor(`${path}/x`)).toBe(key);
  });

  it('ROUTE_CAPABILITIES comes from the registry, the more specific path first', () => {
    expect(ROUTE_CAPABILITIES.length).toBe(MODULE_ROUTES.length);
    const qr = ROUTE_CAPABILITIES.findIndex(([p]) => p === '/admin/tables/qr');
    const tables = ROUTE_CAPABILITIES.findIndex(([p]) => p === '/admin/tables');
    expect(qr).toBeGreaterThanOrEqual(0);
    expect(qr).toBeLessThan(tables);
    expect(capabilityFor('/admin/tables/qr')).toBe('qr-ordering');
    expect(capabilityFor('/pos')).toBeUndefined();
    expect(capabilityFor('/stocktake')).toBeUndefined();
  });

  it.each(MODULE_ROUTES.map((r) => [r.path, r]))('the page for %s loads as a component', async (_path, route) => {
    const mod = await route.load();
    expect(typeof mod.default).toBe('function');
  });

  it('lazyPage gives the same component every time for one route', () => {
    const route = fakeRoute();
    expect(lazyPage(route)).toBe(lazyPage(route));
    expect(route.load).not.toHaveBeenCalled();
  });

  it('does not download a page when its capability is off', async () => {
    const route = fakeRoute('stock');
    renderPage(route, ['tables']);
    expect(await screen.findByText(OFF, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('Loaded fake page')).not.toBeInTheDocument();
    expect(route.load).not.toHaveBeenCalled();
  });

  it('downloads and shows the page once the capability is on', async () => {
    const route = fakeRoute('stock');
    renderPage(route, ['stock']);
    expect(await screen.findByText('Loaded fake page', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(route.load).toHaveBeenCalledTimes(1);
  });

  it('navItem gives the menu entry for a user with the role', () => {
    expect(navItem('/stock', () => true, t)).toEqual({ to: '/stock', label: 'T:nav.stock' });
    expect(navItem('/reservations', (roles) => roles.includes('waiter'), t)).toEqual({ to: '/reservations', label: 'T:nav.reservations' });
  });

  it('navItem gives nothing without the role, for a route with no menu entry, or for an unknown path', () => {
    expect(navItem('/stock', () => false, t)).toBe(false);
    expect(navItem('/kitchen', (roles) => roles.includes('waiter') && !roles.includes('kitchen'), t)).toBe(false);
    expect(navItem('/stock/report', () => true, t)).toBe(false);
    expect(navItem('/admin/tables/qr', () => true, t)).toBe(false);
    expect(navItem('/nope', () => true, t)).toBe(false);
    expect(moduleRoute('/nope')).toBeUndefined();
  });

  it('AppRouter imports no module page directly, so each page is its own bundle', () => {
    const router = readFileSync(resolve(__dirname, '../AppRouter.jsx'), 'utf8');
    for (const page of PAGES) {
      expect(router).not.toMatch(new RegExp(`import\\s+${page}\\b`));
    }
    expect(router).toContain('MODULE_ROUTES.map');
  });
});
