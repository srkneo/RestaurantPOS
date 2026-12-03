import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

// OT2: written by Claude, same flow as the other QA3 outlet type specs.
test('QA3 food-truck: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'food-truck',
    label: 'Food truck',
    capabilities: [
      'kitchen-screen', 'tokens', 'stock', 'recipes', 'combos', 'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: false,
    orderMode: 'takeaway',
    itemName: 'Veg Burger',
  });
});
