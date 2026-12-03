import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

// OT2: written by Claude, same flow as the other QA3 outlet type specs; Tomato is sold by kg.
test('QA3 fruit-veg-shop: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'fruit-veg-shop',
    label: 'Fruit and vegetable shop',
    capabilities: [
      'stock', 'sell-by-weight', 'simple-counter', 'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: true,
    orderMode: 'simple-counter',
    itemName: 'Tomato',
    weightButton: '500 g',
  });
});
