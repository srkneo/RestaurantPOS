import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 sweet-shop: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'sweet-shop',
    label: 'Sweet shop',
    capabilities: [
      'feedback', 'loyalty', 'stock', 'combos', 'sell-by-weight', 'simple-counter',
      'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: true,
    orderMode: 'simple-counter',
    itemName: 'Samosa',
  });
});
