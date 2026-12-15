// MENU2b (Mahesh, 13 Dec 2026): the POS menu drop-down (Lunch, Bar, Party). The choice is kept on this device.
// The POS keeps loading every dish (so its saved menu works offline) and shows only the chosen menu's categories.
export const MENU_KEY = 'pos.menuId';

// The chosen menu id, or null when there is nothing to choose (0 or 1 menu turned on).
export function pickMenu(menus, stored, defaultId) {
  const list = menus ?? [];
  if (list.length < 2) return null;
  if (list.some((m) => m.id === stored)) return stored;
  if (list.some((m) => m.id === defaultId)) return defaultId;
  return list[0].id;
}

// Dishes of the chosen menu (dishes with no category are in no menu); every dish when no menu is chosen.
export function itemsOfMenu(items, menus, menuId) {
  if (menuId == null) return items ?? [];
  const menu = (menus ?? []).find((m) => m.id === menuId);
  if (!menu) return items ?? [];
  const ids = new Set(menu.categoryIds ?? []);
  return (items ?? []).filter((i) => i.categoryId != null && ids.has(i.categoryId));
}

export function readMenuChoice() {
  try {
    const n = Number(localStorage.getItem(MENU_KEY));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function saveMenuChoice(id) {
  try {
    localStorage.setItem(MENU_KEY, String(id));
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
}
