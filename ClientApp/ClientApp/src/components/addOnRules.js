// ADD1b (Mahesh, 10 Dec): the rules of an add-on group (Crust: choose 1, Toppings: up to 3), shared by the POS and QR
// dialog and the Menu page. The server checks the same rules when the order is placed (Modules/Menu/MenuAddOnGroups.cs).

// "Choose 1", "Up to 3" or "Choose 1 to 3".
export function ruleText(t, group) {
  const min = Number(group?.minChoices ?? 0);
  const max = Number(group?.maxChoices ?? 1);
  if (min === max) return t('addon.ruleExactly', { n: max });
  if (min === 0) return t('addon.ruleUpTo', { n: max });
  return t('addon.ruleRange', { min, max });
}

// The price of a choice for the chosen size name; no size price (or no size) = the choice's own price.
export function choicePrice(choice, sizeName) {
  if (sizeName) {
    const wanted = String(sizeName).toLowerCase();
    const sized = (choice?.sizePrices ?? []).find((p) => String(p.size).toLowerCase() === wanted);
    if (sized) return Number(sized.price);
  }
  return Number(choice?.price ?? 0);
}

// The first group whose Min is not met yet, or null. picks: { [groupId]: [choiceId, ...] }.
export function firstMissing(groups, picks) {
  return (groups ?? []).find((g) => (picks?.[g.id] ?? []).length < Number(g.minChoices ?? 0)) ?? null;
}
