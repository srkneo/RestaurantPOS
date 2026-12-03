import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

// OT2: written by Claude, same flow as the other QA3 outlet type specs; Chicken Curry Cut is sold by kg.
test('QA3 meat-fish-shop: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'meat-fish-shop',
    label: 'Meat and fish shop',
    capabilities: [
      'stock', 'sell-by-weight', 'simple-counter', 'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: true,
    orderMode: 'simple-counter',
    itemName: 'Chicken Curry Cut',
    weightButton: '1 kg',
  });
});
