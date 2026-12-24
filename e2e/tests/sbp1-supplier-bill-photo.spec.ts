import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const photo = { name: 'bill.png', mimeType: 'image/png', buffer: PIXEL };

// SBP1 (owner, 23 Dec 2026): a photo of the supplier's bill fills the form. The reader needs a key that the test server does not have, so its answer
// is given here; everything around it is real.
test('SBP1-01 a bill photo fills the form, an unknown name is picked once, and the stock comes in on Save', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const add = (name: string) => api.post('/api/retail/products', { data: { name, gstRate: 5, hsn: '1006', mrp: 80, sellingPrice: 75, unit: 'pack' } }).then(ok);
  const rice = await add(`Photo Rice ${id}`);
  const soap = await add(`Photo Soap ${id}`);

  await signIn(page);
  await page.goto('/retail/purchases');
  await page.getByRole('button', { name: 'Enter supplier bill' }).click();
  // Without a key the owner is told to type the bill (negative).
  await page.locator('input[type=file]').setInputFiles(photo);
  await expect(page.getByRole('alert')).toContainText('Reading a bill from photos is not switched on yet.');

  const read = { mrp: 80, gstRate: 5, batchNo: null, expiryDate: null };
  await page.route('**/api/retail/purchases/photo', (route) => route.fulfill({
    json: {
      supplier: `Photo Supplier ${id}`, gstin: null, billNo: 'PH-1', billDate: null, total: 700, leftToday: 29,
      lines: [
        { name: 'PHOTO RICE', quantity: 10, rate: 50, ...read, product: rice, choices: [] },
        { name: `PH SOAP ${id}`, quantity: 5, rate: 40, ...read, product: null, choices: [{ id: soap.id, name: soap.name }] },
      ],
    },
  }));
  await page.locator('input[type=file]').setInputFiles([photo, photo]);
  await expect(page.getByText(/The paper bill says ₹700\.00 in all/)).toBeVisible();
  await expect(page.getByLabel('Supplier', { exact: true })).toHaveValue(`Photo Supplier ${id}`);
  await expect(page.getByLabel(`Quantity of ${rice.name}`)).toHaveValue('10');
  const remembered = page.waitForResponse((r) => r.url().endsWith('/photo/names'));
  await page.getByRole('button', { name: soap.name }).click();
  expect((await remembered).status()).toBe(204);
  await expect(page.getByLabel(`Cost price of ${soap.name}`)).toHaveValue('40');
  await expect(page.getByTestId('retail-photo-ask')).toHaveCount(0);

  const stock = async (name: string) => (await ok(await api.get(`/api/retail/stock?q=${encodeURIComponent(name)}`)))[0].onHand;
  expect(await stock(rice.name)).toBe(0);
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByText(new RegExp(`Bill PH-1 from Photo Supplier ${id} saved`))).toBeVisible();
  expect(await stock(rice.name)).toBe(10);
  expect(await stock(soap.name)).toBe(5);
});
