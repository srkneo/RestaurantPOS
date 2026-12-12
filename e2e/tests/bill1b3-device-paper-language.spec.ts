import { test, expect } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// BILL1b3: on Printer on this device the owner picks 58 mm and a bill language for this device only; this device's
// bill print page then prints narrow in that language while the shop setting stays as it was. Another device (a new
// browser) keeps the shop language, and Use the shop setting brings this device back to it. Nothing shared is changed.

const BILL_NO: Record<string, string> = { en: 'Bill No', gu: 'બિલ નં.', hi: 'बिल नं.' };

test('BILL1b3 this device prints 58 mm in its own bill language; another device and Use the shop setting keep the shop language', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const shop = await ok(await api.get('/api/print-settings'));
  const shopLang: string = shop.printLanguage ?? 'en';
  const deviceLang = shopLang === 'hi' ? 'gu' : 'hi';

  const category = await addCategory(api, `Bill1b3 Cat ${id}`);
  const tea = await addItem(api, { name: `Bill1b3 Tea ${id}`, price: 30, categoryId: category.id });
  const order = await ok(await api.post('/api/orders', {
    data: {
      orderType: 'Takeaway', customerName: `Bill1b3 Guest ${id}`, clientOrderId: crypto.randomUUID(),
      items: [{ menuItemId: tea.id, quantity: 2 }],
    },
  }));
  const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));

  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  await page.goto('/printer');
  await expect(page.getByRole('heading', { name: 'Printer on this device' })).toBeVisible();
  await page.getByLabel('Paper width').selectOption('58');
  await page.getByLabel('Bill language on this device').selectOption(deviceLang);
  await page.reload();
  await expect(page.getByLabel('Bill language on this device')).toHaveValue(deviceLang);

  await page.goto(`/print/bill/${bill.id}`);
  const receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByText(`Bill1b3 Tea ${id}`)).toBeVisible();
  await expect(receipt.getByText(BILL_NO[deviceLang], { exact: true })).toBeVisible();
  const box = await receipt.boundingBox();
  // 58 mm paper prints 48 mm (about 181 px); 80 mm paper prints 72 mm (about 272 px).
  expect(box?.width ?? 0).toBeLessThan(200);
  const after = await ok(await api.get('/api/print-settings'));
  expect(after.printLanguage).toBe(shop.printLanguage);
  expect(after.paperWidth).toBe(shop.paperWidth);

  // Negative: another device (a new browser) prints the same bill with the shop setting.
  const other = await (await browser.newContext()).newPage();
  await signIn(other);
  await other.goto(`/print/bill/${bill.id}`);
  const otherReceipt = other.getByTestId('bill-receipt');
  await expect(otherReceipt.getByText(`Bill1b3 Tea ${id}`)).toBeVisible();
  await expect(otherReceipt.getByText(BILL_NO[shopLang], { exact: true })).toBeVisible();
  await expect(otherReceipt.getByText(BILL_NO[deviceLang], { exact: true })).toHaveCount(0);
  await other.context().close();

  // Back to Use the shop setting on this device: the shop language again.
  await page.goto('/printer');
  await page.getByLabel('Bill language on this device').selectOption('');
  await page.goto(`/print/bill/${bill.id}`);
  await expect(page.getByTestId('bill-receipt').getByText(BILL_NO[shopLang], { exact: true })).toBeVisible();
  await page.context().close();
});
