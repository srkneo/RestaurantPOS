import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 dairy: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'dairy',
    label: 'Dairy',
    capabilities: [
      'loyalty', 'stock', 'sell-by-weight', 'simple-counter', 'shifts', 'credit-notes', 'expenses',
    ],
    simpleCounter: true,
    orderMode: 'simple-counter',
    itemName: 'Full Cream Milk',
    weightButton: '500 ml',
  });
});
