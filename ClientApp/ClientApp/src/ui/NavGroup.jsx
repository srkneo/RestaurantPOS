import React, { useEffect, useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import Icon from './Icon';
import { removeNavGroup, setNavGroup } from './navRegistry';
import { onPhoneAlone, phoneHasPage } from '../phone/where';
import { capabilityFor, isFoodPage, isGroceryOnly, useCapabilities } from '../CapabilityContext';

// One heading of the main menu that opens a short list of pages. With only one page for this user it is a plain link,
// and with none it is not shown. Closes on a click outside, on Escape and when a page is chosen.
export default function NavGroup({ label, items: allItems, icon }) {
  // C8: pages of a capability the business does not have are left out of the menu.
  const capabilities = useCapabilities();
  // GROCUI6: a grocery-only store has no food pages.
  const groceryOnly = isGroceryOnly(capabilities);
  // Wait for /api/me/capabilities before showing gated groups so links not in the plan never flash on load.
  const items = capabilities.loading ? [] : allItems.filter((i) => capabilities.has(capabilityFor(i.to)) && !(groceryOnly && isFoodPage(i.to))
    && (!onPhoneAlone() || phoneHasPage(i.to)));
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const id = useId();
  // KEY3 (22 Dec 2026): "Go to" (Ctrl+K) offers what is in the menu now.
  useEffect(() => { setNavGroup(id, { label, items }); });
  useEffect(() => () => removeNavGroup(id), [id]);

  // KEY3: Down opens the list and goes to its first page, the arrows move in it, Esc closes it and stays on the heading.
  const links = () => [...(ref.current?.querySelectorAll('.pos-nav-menu a') ?? [])];
  const onMenuKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const go = () => {
        const list = links();
        const at = list.indexOf(document.activeElement);
        (at < 0 ? list[step > 0 ? 0 : list.length - 1] : list[(at + step + list.length) % list.length])?.focus();
      };
      if (open) go();
      else {
        setOpen(true);
        setTimeout(go, 0);
      }
    } else if (e.key === 'Escape' && open) {
      setOpen(false);
      ref.current?.querySelector('button')?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setOpen(false);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  if (items.length === 1) return <NavLink to={items[0].to}>{icon && <Icon name={icon} className="me-1" />}{items[0].label}</NavLink>;

  const active = items.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));
  return (
    <div className="pos-nav-group" ref={ref} onKeyDown={onMenuKey}>
      <button type="button" className={`pos-nav-toggle${active ? ' active' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon && <Icon name={icon} />}{label} <Icon name="chevron-down" className="pos-nav-chevron" />
      </button>
      {open && (
        <div className="pos-nav-menu">
          {items.map((i) => <NavLink key={i.to} to={i.to} onClick={() => setOpen(false)}>{i.label}</NavLink>)}
        </div>
      )}
    </div>
  );
}
