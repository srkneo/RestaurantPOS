import { isFoodPage, isGroceryOnly } from '../CapabilityContext';
import { moduleRoute } from '../modules/registry';
import { adminMenuItems } from '../ui/adminMenu';

// HELP1a: which answers this person may see. The same rules as the menu, from the same places: the module registry (roles and
// feature of a page), the Admin menu, and the food pages that a grocery-only shop does not have. No second list.
const same = (key) => key;

// who: { roles, keys, has, pc } with keys and has from useCapabilities, pc from useLicenceRequired (true = shop PC).
export function mayOpen(path, who) {
  const grocery = isGroceryOnly(who);
  if (grocery && isFoodPage(path)) return false;
  const route = moduleRoute(path);
  if (route) return route.roles.some((r) => who.roles.includes(r)) && who.has(route.capability);
  const admin = (roles, pc) => adminMenuItems(roles, same, pc).some((i) => i.to === path);
  if (admin(['admin'], true) || admin(['admin'], false)) return admin(who.roles, who.pc);
  return true;
}

const FEATURES = {
  // Restaurants, cafes, bakeries: everything that sells from the menu.
  food: (who) => !isGroceryOnly(who),
  // Shops with the grocery counter. When the features could not be loaded, only on a page of the counter itself.
  retail: (who) => (who.keys === null ? (who.path ?? '').startsWith('/retail') : who.has('retail')),
  pc: (who) => who.pc === true,
  cloud: (who) => who.pc === false,
};

export function maySee(answer, who) {
  const features = answer.for ? answer.for.split(' ') : [];
  // "!stock": only where this feature is off (and we know it): the answer that says how to get it.
  if (!features.every((f) => (f.startsWith('!') ? who.keys !== null && !who.has(f.slice(1)) : FEATURES[f] ? FEATURES[f](who) : who.has(f)))) return false;
  if (answer.roles && !answer.roles.split(' ').some((r) => who.roles.includes(r))) return false;
  return !answer.to || pageOf(answer, who) !== undefined;
}

// The page of an answer: the first one of its pages that this person may open ("/admin/menu /retail/products").
export const pageOf = (answer, who) => answer.to?.split(' ').find((path) => mayOpen(path, who));
