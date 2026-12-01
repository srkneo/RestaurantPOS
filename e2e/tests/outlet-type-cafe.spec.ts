import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 cafe: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'cafe',
    label: 'Cafe',
    capabilities: [
      'tables', 'kitchen-screen', 'tokens', 'qr-ordering', 'feedback', 'loyalty',
      'stock', 'recipes', 'combos', 'shifts', 'credit-notes', 'tips', 'expenses',
    ],
    simpleCounter: false,
    orderMode: 'takeaway-with-name',
    itemName: 'Cappuccino',
  });
});
