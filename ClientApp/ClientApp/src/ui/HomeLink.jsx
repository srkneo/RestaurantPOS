import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { useCapabilities, isGroceryOnly } from '../CapabilityContext';
import { useT } from '../i18n/I18nContext';
import { CAPTAIN_ROLES, POS_ROLES } from '../modules/roles';

// HOME1 (owner, 28 Dec 2026): a tap on the name of the shop opens the page this person works on, instead of Menu and then POS. The same
// pages as HomeRedirect in AppRouter.jsx, but straight to them: going over "/" would start the order page again and lose what is typed.
export function homePage(roles, capabilities) {
  if (roles.includes('platform')) return '/platform';
  if (isGroceryOnly(capabilities) && roles.some((r) => POS_ROLES.includes(r))) return '/retail/billing';
  if (roles.some((r) => CAPTAIN_ROLES.includes(r))) return '/pos';
  return roles.includes('kitchen') ? '/kitchen' : '/';
}

export default function HomeLink({ children }) {
  const t = useT();
  const { user } = useAuth();
  const capabilities = useCapabilities();
  const { pathname } = useLocation();
  const to = homePage(user?.roles ?? [], capabilities);
  const here = pathname === to;
  return (
    <Link to={to} className="pos-home-link" title={t('nav.home')} aria-label={t('nav.home')} onClick={(e) => { if (here) e.preventDefault(); }}>{children}</Link>
  );
}
