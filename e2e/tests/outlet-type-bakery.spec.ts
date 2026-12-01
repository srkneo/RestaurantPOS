import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 bakery: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'bakery',
    label: 'Bakery',
    capabilities: [
      'feedback', 'loyalty', 'stock', 'recipes', 'combos', 'sell-by-weight', 'simple-counter',
      'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: true,
    orderMode: 'simple-counter',
    itemName: 'Chocolate Pastry',
  });
});
