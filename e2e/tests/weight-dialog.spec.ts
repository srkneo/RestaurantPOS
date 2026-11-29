import { test, expect, request, type Page, type APIRequestContext } from '@playwright/test';
import { BASE_URL, addCategory, addItem, addOnPos, addStaff, ok, ownerApi, pageAs, placedToken, ticket, uid } from './support/pos';

test.use({ viewport: { width: 390, height: 844 } });

async function createBusiness(api: APIRequestContext, name: string) {
  return ok(await api.post('/api/platform/tenants', {
    data: {
      restaurantName: name, outletName: 'Main', ownerName: 'Owner', ownerEmail: `${name}@e2e.local`,
      ownerPassword: 'Owner#2026xy', outletType: 'dairy', capabilities: ['stock'],
    },
  }));
}

async function fillDemoData(api: APIRequestContext) {
  // Assuming there's an endpoint to fill demo data
  return ok(await api.post('/api/admin/demo-data'));
}

async function addManager(api: APIRequestContext, name: string, pin: string) {
  return ok(await api.post('/api/admin/staff', {
    data: {
      name: name, email: `${name}@e2e.local`, password: 'Manager#2026xy', role: 'manager', pin: pin,
    },
  }));
}

test('WD1 the weight dialog appears and behaves correctly on the POS', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const businessName = `wd-${id}`;
  await createBusiness(api, businessName);
  await fillDemoData(api);
  const managerPin = `pin-${id}`;
  await addManager(api, `Manager ${id}`, managerPin);

  const manager = await addStaff(api, 'manager', `Manager ${id}`);
  const page = await pageAs(browser, manager.email, manager.password);
  await expect(page).toHaveURL(/\/pos/);

  await addOnPos(page, 'Full Cream Milk');
  await expect(page.getByRole('dialog', { name: 'Full Cream Milk' })).toBeVisible();
  const dialogBox = page.getByRole('dialog', { name: 'Full Cream Milk' }).boundingBox();
  expect(dialogBox.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(844);

  await page.getByRole('button', { name: '500 ml' }).click();
  await expect(page.getByRole('dialog', { name: 'Full Cream Milk' })).toHaveCount(0);
  await expect(page.getByText('Full Cream Milk (500 ml)')).toBeVisible();

  await addOnPos(page, 'Full Cream Milk');
  await page.getByLabelText('Amount in litre').fill('0');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('alert')).toHaveTextContent('Enter more than 0 and at most 100');
  await expect(page.getByRole('dialog', { name: 'Full Cream Milk' })).toBeVisible();
  await expect(page.getByText('Full Cream Milk (500 ml)')).toHaveCount(1);

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog', { name: 'Full Cream Milk' })).toHaveCount(0);
  await expect(page.getByText('Full Cream Milk (500 ml)')).toHaveCount(1);
});
