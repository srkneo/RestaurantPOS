import { test, expect } from '@playwright/test';
import { pageAs, placeTakeaway, ticket, uid } from './support/pos';

// KDS2: the kitchen screen works with only a keyboard or a TV remote (OK = Enter).
test('KDS2: keyboard only - focus a ticket, Enter twice, the ticket is ready and leaves the screen', async ({ browser }) => {
  const kitchen = await pageAs(browser);
  await kitchen.goto('/kitchen');
  await expect(kitchen.getByRole('heading', { name: 'Kitchen', exact: true })).toBeVisible({ timeout: 15_000 });
  const pos = await pageAs(browser);
  const token = await placeTakeaway(pos, `KDS2 ${uid()}`, ['Classic Burger']);

  const card = ticket(kitchen, token);
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.focus();
  await expect(card).toBeFocused();
  await kitchen.keyboard.press('Enter');
  await expect(card.getByText('Cooking', { exact: true })).toBeVisible();
  await expect(card).toBeFocused();
  await kitchen.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await pos.close();
  await kitchen.close();
});

test('KDS2 negative: other keys do nothing to a ticket', async ({ browser }) => {
  const kitchen = await pageAs(browser);
  await kitchen.goto('/kitchen');
  await expect(kitchen.getByRole('heading', { name: 'Kitchen', exact: true })).toBeVisible({ timeout: 15_000 });
  const pos = await pageAs(browser);
  const token = await placeTakeaway(pos, `KDS2 neg ${uid()}`, ['Classic Burger']);

  const card = ticket(kitchen, token);
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.focus();
  await kitchen.keyboard.press('x');
  await kitchen.keyboard.press('Space');
  await expect(card.getByRole('button', { name: 'Start cooking' })).toBeVisible();
  await expect(card.getByText('Cooking', { exact: true })).toHaveCount(0);
  await pos.close();
  await kitchen.close();
});
