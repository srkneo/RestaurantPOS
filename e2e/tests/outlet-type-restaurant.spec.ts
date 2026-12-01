import { test } from '@playwright/test';
import { verifyOutletTypeFlow } from './support/outletTypeFlow';

test('QA3 restaurant: create with demo data, verify capabilities and pay an order', async ({ page }) => {
  await verifyOutletTypeFlow(page, {
    type: 'restaurant',
    label: 'Restaurant',
    capabilities: [
      'tables', 'kitchen-screen', 'tokens', 'reservations', 'qr-ordering', 'feedback', 'loyalty',
      'stock', 'recipes', 'combos', 'shifts', 'credit-notes', 'tips', 'expenses',
    ],
    simpleCounter: false,
    orderMode: 'dine-in',
    itemName: 'Samosa',
  });
});
