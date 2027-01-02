import { expect, test } from '@playwright/test';
import { category, dish, newBusiness, order } from './support/biz';
import { OWNER_PASSWORD, STAFF_PASSWORD, addStaff, pageAs } from './support/pos';

// HELP5 (25 Dec 2026): "/" opens the list of commands above the box; a picked command does the same as the sentence.
test('HELP5 commands with the keyboard, and only those that the role may use', async ({ browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Help Commands', { type: 'restaurant' });
  const cat = await category(biz.api, 'Mains');
  const tikka = await dish(biz.api, cat.id, 'Paneer Tikka', 180, { taxRate: 0 });
  const placed = await order(biz.api, [{ menuItemId: tikka.id, quantity: 1 }]);
  const waiter = await addStaff(biz.api, 'waiter', 'Ravi');

  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Alt+h');
  const box = page.getByRole('combobox', { name: 'Ask a question about the software' });
  await expect(page.getByRole('option').first()).toBeVisible();
  const commands = page.getByRole('listbox', { name: 'Commands' });

  await page.keyboard.type('/can');
  await expect(commands.getByRole('option').first()).toContainText('cancel order');
  // The list is above the box, and inside the screen.
  const [list, input] = [await commands.boundingBox(), await box.boundingBox()];
  expect(list!.y + list!.height).toBeLessThanOrEqual(input!.y);
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('cancel order: ');
  await expect(box).toBeFocused();
  await expect(page.locator('.help-hint')).toContainText('order number, like 45, or table 5');
  await page.keyboard.type(String(placed.tokenNumber));
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nothing is changed yet. Is this right?')).toBeVisible();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  expect((await (await biz.api.get(`/api/orders/${placed.orderId}`)).json()).status).toBe('Received');

  // Tab picks too; Esc closes the list first and Help after it.
  await box.fill('/change pr');
  await page.keyboard.press('Tab');
  await expect(box).toHaveValue('change price: ');
  await box.fill('/');
  await page.keyboard.press('Escape');
  await expect(commands).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Help' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Help' })).toBeHidden();
  await page.context().close();

  // Neg: a waiter has no command of the till or of the owner.
  const other = await pageAs(browser, waiter.email, STAFF_PASSWORD);
  await other.keyboard.press('Alt+h');
  await other.getByRole('button', { name: 'Commands: type /' }).click();
  const theirs = other.getByRole('listbox', { name: 'Commands' });
  await expect(theirs.getByRole('option', { name: /^move table/ })).toBeVisible();
  await expect(theirs.getByRole('option', { name: /^(cancel order|change price|find bill|correct payment)/ })).toHaveCount(0);
  await other.context().close();
});
