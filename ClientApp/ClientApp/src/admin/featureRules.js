// FEAT1 (24 Dec 2026): some features cannot go together. A shop bills in one way (orders with a kitchen, a quick counter or grocery
// billing); the other features belong to one side or fit every shop. The server sends the side as `group` with every feature
// (Modules/Platform/CapabilityRules.cs) and refuses a list that does not fit the outlet type.
const COUNTER = 'simple-counter';
const GROCERY = 'retail';
const KITCHEN = ['kitchen-screen', 'tokens'];

// C9: ticking a feature also ticks what it needs (QR ordering needs tables).
function withNeeds(all, keys) {
  const result = new Set(keys);
  let added = true;
  while (added) {
    added = false;
    for (const c of all) {
      const missing = result.has(c.key) ? (c.dependsOn ?? []).filter((d) => !result.has(d)) : [];
      missing.forEach((d) => result.add(d));
      added = added || missing.length > 0;
    }
  }
  return result;
}

// C9: unticking a feature also unticks the features that need it.
function withoutDependents(all, keys, removed) {
  const result = new Set(keys);
  result.delete(removed);
  let dropped = true;
  while (dropped) {
    const lost = all.filter((c) => result.has(c.key) && (c.dependsOn ?? []).some((d) => !result.has(d)));
    lost.forEach((c) => result.delete(c.key));
    dropped = lost.length > 0;
  }
  return result;
}

const inOrder = (all, set) => all.map((c) => c.key).filter((k) => set.has(k));

// C9b: the next ticked list in registry order after ticking or unticking one feature.
export function nextCapabilities(all, current, key, on) {
  return inOrder(all, on ? withNeeds(all, [...current, key]) : withoutDependents(all, current, key));
}

const groupsOf = (all, keys) => new Set(all.filter((c) => keys.includes(c.key)).map((c) => c.group));

// How a list of features bills: 'orders', 'counter', 'grocery', or 'mixed' for an older business that has more than one side.
export function billingOf(all, keys) {
  const groups = groupsOf(all, keys);
  if (groups.has('grocery')) return groups.has('orders') || groups.has('food') ? 'mixed' : 'grocery';
  if (keys.includes(COUNTER)) return groups.has('orders') ? 'mixed' : 'counter';
  return 'orders';
}

// The ways of billing a type can choose from: a grocery type has one, a custom business has all.
export function billingChoices(type) {
  if (!type) return ['orders', 'counter', 'grocery'];
  return type.grocery ? ['grocery'] : ['orders', 'counter'];
}

const HIDDEN = {
  orders: ['counter', 'grocery'],
  counter: ['orders', 'counter', 'grocery'],
  grocery: ['orders', 'counter', 'food'],
  mixed: [],
};

// The features to tick for a way of billing. The way itself (quick counter, grocery billing) is the round button, not a box.
// A feature that needs another one comes right after it.
export function shownFeatures(all, billing) {
  const shown = all.filter((c) => !HIDDEN[billing].includes(c.group) && !(billing === 'grocery' && c.key === GROCERY));
  const needs = (c) => shown.find((x) => (c.dependsOn ?? []).includes(x.key));
  return shown.filter((c) => !needs(c)).flatMap((c) => [{ ...c, under: false }, ...shown.filter((x) => needs(x) === c).map((x) => ({ ...x, under: true }))]);
}

// Another way of billing: what cannot go with it is taken off, what it is made of is put on.
export function changeBilling(all, keys, billing) {
  const allowed = new Set({ orders: ['orders', 'food'], counter: ['food'], grocery: ['grocery'] }[billing]);
  const next = new Set(all.filter((c) => keys.includes(c.key) && (allowed.has(c.group) || !['orders', 'counter', 'food', 'grocery'].includes(c.group))).map((c) => c.key));
  const own = { orders: groupsOf(all, keys).has('orders') ? [] : KITCHEN, counter: [COUNTER], grocery: [COUNTER, GROCERY] }[billing];
  own.forEach((k) => next.add(k));
  return inOrder(all, withNeeds(all, next));
}
