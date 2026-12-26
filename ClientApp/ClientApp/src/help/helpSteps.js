import { moduleRoute } from '../modules/registry';
import { adminMenuItems } from '../ui/adminMenu';
import { navPages } from '../ui/navRegistry';

// HELP1a: a step is plain text. {key} is the name of a button from the language file and {@/page} is the way to a page in the
// menu ("Admin → Staff"), both in bold and exactly as on the screen. So a renamed button or a moved page is right in every
// answer at once, and a name that does not exist fails the test.
const NAME = /\{(@?[\w./|-]+)\}/g;

export const namesOf = (step) => [...step.matchAll(NAME)].map((m) => m[1]);

// The pages that are in the menu without a module or the Admin group (AppRouter.jsx).
export const PAGE_NAMES = {
  '/pos': 'nav.pos', '/orders': 'nav.orders', '/day-close': 'nav.dayClose', '/printer': 'printer.nav', '/admin/menu': 'nav.menu',
  '/reports/day': 'nav.dayReport', '/admin/reports': 'nav.reports', '/admin/analysis': 'nav.analysis', '/about': 'about.title', '/help': 'help.title',
};

export function pageKey(path) {
  if (PAGE_NAMES[path]) return PAGE_NAMES[path];
  const route = moduleRoute(path);
  if (route?.label) return route.label;
  const same = (key) => key;
  return [true, false].flatMap((pc) => adminMenuItems(['admin'], same, pc)).find((i) => i.to === path)?.label;
}

// The names on the way to a page: its group in this person's menu, and the page. "/admin/menu|/retail/products" means the first
// of these in the menu. Without a menu (kitchen screen) only the name of the page.
export function pageWay(paths, t) {
  const list = paths.split('|');
  const menu = navPages();
  const inMenu = list.map((path) => menu.find((p) => p.to === path)).find(Boolean);
  if (inMenu) return inMenu.group ? [inMenu.group, inMenu.label] : [inMenu.label];
  const key = pageKey(list[0]);
  return [key ? t(key) : list[0]];
}

// A long name on the screen explains itself after a bracket or colon; the answer needs only the name.
const shortName = (name) => (name.length > 40 ? name.split(/ \(|: /)[0] : name);

// "{nav.staff} → {staff.add}" becomes [{ text: 'Staff', bold: true }, { text: ' → ' }, { text: 'Add staff', bold: true }].
export function stepParts(step, t) {
  const parts = [];
  let from = 0;
  for (const m of step.matchAll(NAME)) {
    if (m.index > from) parts.push({ text: step.slice(from, m.index), bold: false });
    if (m[1].startsWith('@')) {
      pageWay(m[1].slice(1), t).forEach((name, n) => {
        if (n > 0) parts.push({ text: ' → ', bold: false });
        parts.push({ text: name, bold: true });
      });
    } else parts.push({ text: shortName(t(m[1])), bold: true });
    from = m.index + m[0].length;
  }
  if (from < step.length) parts.push({ text: step.slice(from), bold: false });
  return parts;
}

export const plainStep = (step, t) => stepParts(step, t).map((p) => p.text).join('');
