import { test, expect, Page } from '@playwright/test';
import { uid } from './support/pos';

const email = process.env.E2E_EMAIL ?? 'admin@pos.local';
const password = process.env.E2E_PASSWORD ?? 'ChangeMe#12345';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

test('owner names the store and adds a table the POS can use', async ({ page }) => {
  await signIn(page);
  const suffix = uid();

  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('link', { name: 'Store', exact: true }).click();
  const name = `E2E Dining ${suffix}`;
  await page.getByLabel('Business name').fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Store profile saved.')).toBeVisible();
  await page.reload();
  await expect(page.locator('.pos-store-name')).toHaveText(name);

  const table = `AP ${suffix}`;
  await page.getByRole('button', { name: 'Menu & stock', exact: true }).click();
  await page.getByRole('link', { name: 'Tables', exact: true }).click();
  await page.getByRole('button', { name: 'Add table' }).click();
  await page.getByRole('dialog').getByLabel('Table number or name').fill(table);
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: table, exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'POS', exact: true }).click();
  await page.getByLabel('Table', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Tables' }).getByRole('button', { name: `Table ${table}`, exact: true })).toHaveCount(1);
});
