// CATD1b (Mahesh, 13 Dec 2026): a discount on one category only (10% off drinks).

// Categories of the dishes on this order, from the POS menu (dishes with no category, open items and unknown dishes are left out).
export function billCategories(orderItems, menuItems) {
  const menu = new Map((menuItems ?? []).map((m) => [m.id, m]));
  const found = new Map();
  for (const item of orderItems ?? []) {
    const dish = menu.get(item.menuItemId);
    if (dish?.categoryId != null && dish.category && !found.has(dish.categoryId)) found.set(dish.categoryId, dish.category);
  }
  return [...found].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

// "Discount (Drinks 10%)" when the bill's discount was on one category; the plain label otherwise.
export function discountLabel(bill, t, plainKey) {
  // CPN1b2: a coupon or customer group discount is named on the line too.
  if (bill?.couponCode) return t('coupon.line', { code: bill.couponCode });
  if (bill?.customerGroupName) return t('offerGroup.line', { name: bill.customerGroupName, percent: Number(bill.customerGroupPercent ?? 0) });
  if (!bill?.discountCategoryName) return t(plainKey);
  return bill.discountCategoryPercent != null
    ? t('catDisc.linePercent', { name: bill.discountCategoryName, percent: Number(bill.discountCategoryPercent) })
    : t('catDisc.line', { name: bill.discountCategoryName });
}
