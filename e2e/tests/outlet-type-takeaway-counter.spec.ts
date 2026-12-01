import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 takeaway-counter: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'takeaway-counter',
    label: 'Takeaway counter',
    capabilities: [
      'kitchen-screen', 'tokens', 'feedback', 'loyalty',
      'stock', 'recipes', 'combos', 'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: false,
    orderMode: 'takeaway',
    itemName: 'Vada Pav',
  });
});
