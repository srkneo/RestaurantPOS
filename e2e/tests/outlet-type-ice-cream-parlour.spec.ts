import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 ice-cream-parlour: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'ice-cream-parlour',
    label: 'Ice cream parlour',
    capabilities: [
      'feedback', 'loyalty', 'stock', 'combos', 'simple-counter', 'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: true,
    orderMode: 'simple-counter',
    itemName: 'Vanilla Cup',
  });
});
