import { test, expect } from '@playwright/test';
import { addStaff, ownerApi, pageAs, uid } from './support/pos';

test('PRN0: Print settings shows Printer on this device and kitchen users cannot open it', async ({ browser }) => {
  const ownerPage = await pageAs(browser);
  await ownerPage.goto('/admin/billing');
  await expect(ownerPage.getByRole('heading', { name: 'Printer on this device' })).toBeVisible();
  await expect(ownerPage.getByLabel('Print with')).toHaveValue('browser');

  await ownerPage.goto('/printer');
  await expect(ownerPage.getByRole('heading', { name: 'Printer on this device' })).toBeVisible();
  await ownerPage.getByLabel('Paper width').selectOption('58');
  await ownerPage.reload();
  await expect(ownerPage.getByLabel('Paper width')).toHaveValue('58');

  const api = await ownerApi();
  const kitchen = await addStaff(api, 'kitchen', `KdsPrint ${uid()}`);
  const kitchenPage = await pageAs(browser, kitchen.email, kitchen.password);
  await kitchenPage.goto('/printer');
  await expect(kitchenPage.getByText('You do not have access to this page.')).toBeVisible();
});
