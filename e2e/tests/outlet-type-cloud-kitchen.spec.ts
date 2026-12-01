import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 cloud-kitchen: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'cloud-kitchen',
    label: 'Cloud kitchen',
    capabilities: [
      'kitchen-screen', 'tokens', 'stock', 'recipes', 'combos', 'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: false,
    orderMode: 'takeaway-with-name',
    itemName: 'Dal Makhani',
  });
});
