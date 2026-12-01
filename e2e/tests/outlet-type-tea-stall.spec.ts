import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 tea-stall: create with demo data, hide switched-off features and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'tea-stall',
    label: 'Tea stall',
    capabilities: [
      'stock', 'simple-counter', 'shifts', 'expenses',
    ],
    simpleCounter: true,
    orderMode: 'simple-counter',
    itemName: 'Cutting Chai',
  });
});
