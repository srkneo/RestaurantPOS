import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

// C8: the features (capabilities) the signed-in business may use, from GET /api/me/capabilities.
// keys null = everything: nobody signed in, the platform owner, or the server could not answer (an offline till keeps
// working; the server still refuses what is off, C6).
const CapabilityContext = createContext({ keys: null, loading: false, has: () => true });

// Pages that belong to a capability. The more specific path comes first.
export const ROUTE_CAPABILITIES = [
  ['/admin/tables/qr', 'qr-ordering'],
  ['/admin/tables', 'tables'],
  ['/admin/feedback', 'feedback'],
  ['/reservations', 'reservations'],
  ['/expenses', 'expenses'],
  ['/kitchen', 'kitchen-screen'],
  ['/tokens', 'tokens'],
  ['/stock', 'stock'],
  ['/customers', 'loyalty'],
];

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
