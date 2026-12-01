import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 juice-bar: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'juice-bar',
    label: 'Juice bar',
    capabilities: [
      'kitchen-screen', 'tokens', 'feedback', 'loyalty', 'stock', 'recipes', 'combos',
      'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: false,
    orderMode: 'takeaway',
    itemName: 'Orange Juice',
  });
});
