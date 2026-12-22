import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { MODULE_ROUTES } from './modules/registry';

// C8: the features (capabilities) the signed-in business may use, from GET /api/me/capabilities.
// keys null = everything: nobody signed in, the platform owner, or the server could not answer (an offline till keeps
// working; the server still refuses what is off, C6).
const CapabilityContext = createContext({ keys: null, loading: false, has: () => true });

// Pages that belong to a capability, from the module registry (M5). The more specific path comes first.
export const ROUTE_CAPABILITIES = MODULE_ROUTES
  .map((r) => [r.path, r.capability])
  .sort((a, b) => b[0].length - a[0].length);

// FIX7: setup checklist steps (SetupPage step ids) and Settings page sections that belong to a capability.
// A step or section not listed here is always shown; a hidden setup step never counts as left to do.
export const SETUP_STEP_CAPABILITIES = { tables: 'tables', qr: 'qr-ordering' };
export const SETTINGS_SECTION_CAPABILITIES = { tokens: 'tokens' };

export function capabilityFor(path) {
  if (!path) return undefined;
  const match = ROUTE_CAPABILITIES.find(([p]) => path === p || path.startsWith(`${p}/`));
  return match ? match[1] : undefined;
}

export function CapabilityProvider({ children }) {
  const auth = useAuth();
  const user = auth?.user ?? null;
  const needs = !!user && !(user.roles ?? []).includes('platform');
  const [result, setResult] = useState({ user: null, keys: null });

  useEffect(() => {
    if (!needs) return undefined;
    let active = true;
    fetch('/api/me/capabilities')
      .then(async (res) => {
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (active) setResult({ user, keys: Array.isArray(data?.capabilities) ? data.capabilities : null });
      })
      .catch(() => {
        if (active) setResult({ user, keys: null });
      });
    return () => { active = false; };
  }, [user, needs]);

  const ready = needs && result.user === user;
  const keys = ready ? result.keys : null;
  const loading = needs && !ready;
  const has = (key) => !key || keys === null || keys.includes(key);
  return <CapabilityContext.Provider value={{ keys, loading, has }}>{children}</CapabilityContext.Provider>;
}

export const useCapabilities = () => useContext(CapabilityContext);

// GROCUI1 (22 Dec 2026): a store that only sells groceries. Every food type has tables or menu stock ('stock'), so a bakery,
// dairy or cloud kitchen with grocery billing added keeps its POS and Menu. Features not loaded (keys null) = not grocery-only.
export function isGroceryOnly({ keys, has }) {
  return keys !== null && has('retail') && !has('tables') && !has('stock');
}

// GROCUI6 (22 Dec 2026): the pages of the food part (menu, orders, kitchen tickets, the food till and its reports). A grocery-only
// store has its own pages for all of these, so these are not in its menu and their addresses open the grocery counter.
export const FOOD_PAGES = ['/pos', '/orders', '/kots', '/day-close', '/reports/day', '/admin/reports', '/admin/analysis', '/admin/menu'];

export function isFoodPage(path) {
  return FOOD_PAGES.some((p) => path === p || path.startsWith(`${p}/`));
}

// True for a grocery-only store: screens leave out what only food businesses use.
export const useGroceryOnly = () => isGroceryOnly(useCapabilities());
