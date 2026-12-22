import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { isGroceryOnly, useCapabilities } from '../CapabilityContext';
import { navKeyTarget } from './dialogKeys';

// KEY1b (Mahesh, 11 Dec): Alt+P POS, Alt+O Orders, Alt+K Kitchen screen, Alt+R Reports from any staff page, only the pages
// this person's role and the business's features allow. Nothing happens while a window (pop-up) is open.
export default function GlobalKeys() {
  const auth = useAuth();
  const capabilities = useCapabilities();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const handler = useRef(null);
  handler.current = (e) => {
    const roles = auth?.user?.roles ?? [];
    if (roles.length === 0 || document.querySelector('[aria-modal="true"]')) return;
    const to = navKeyTarget(e, roles, capabilities.has, isGroceryOnly(capabilities));
    if (!to) return;
    e.preventDefault();
    if (to !== pathname) void navigate(to);
  };
  useEffect(() => {
    const onKey = (e) => handler.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
