import { test, expect } from '@playwright/test';
import { addCategory, addItem, addStaff, ownerApi, signIn, uid } from './support/pos';

// FAV1: favourite dishes on Menu page and first on POS; only owner and manager may star.
test('FAV1 owner stars a dish, sees it first on POS and unstars; cashier is refused', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Fav ${id}`);
  const dishA = `Fav Alpha ${id}`;
  const dishB = `Fav Beta ${id}`;
  await addItem(api, { name: dishA, price: 100, categoryId: category.id, sortOrder: 1 });
  const itemB = await addItem(api, { name: dishB, price: 120, categoryId: category.id, sortOrder: 2 });
  const cashier = await addStaff(api, 'cashier', `FavCashier ${id}`);

  const ownerPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(ownerPage);
  await ownerPage.goto('/admin/menu');
  await ownerPage.locator('#menu-search').fill(dishB);
  const rowB = ownerPage.getByRole('row', { name: new RegExp(dishB) });
  await rowB.getByRole('button', { name: 'Add to favourites' }).click();
  await expect(rowB.getByRole('button', { name: 'Remove from favourites' })).toBeVisible();

  // POS shows Beta before Alpha in All/search and shows the Favourites chip.
  await ownerPage.goto('/pos');
  const favChip = ownerPage.getByRole('button', { name: '★ Favourites' });
  await expect(favChip).toBeVisible();
  // POS search matches dish names only, so search by the unique id that both names end with.
  await ownerPage.getByLabel('Search menu').fill(id);
  const btnB = ownerPage.getByRole('button', { name: `Add ${dishB}`, exact: true });
  const btnA = ownerPage.getByRole('button', { name: `Add ${dishA}`, exact: true });
  await expect(btnB).toBeVisible();
  await expect(btnA).toBeVisible();
  const boxB = await btnB.boundingBox();
  const boxA = await btnA.boundingBox();
  expect(boxB).not.toBeNull();
  expect(boxA).not.toBeNull();
  expect(boxB!.y < boxA!.y || (boxB!.y === boxA!.y && boxB!.x < boxA!.x)).toBeTruthy();

  await ownerPage.getByLabel('Search menu').fill('');
  await favChip.click();
  await expect(ownerPage.getByRole('button', { name: `Add ${dishB}`, exact: true })).toBeVisible();
  await expect(ownerPage.getByRole('button', { name: `Add ${dishA}`, exact: true })).toBeHidden();

  // Negative: cashier has no star UI on /admin/menu and PUT /favorite returns 403.
  const cashierContext = await browser.newContext();
  const cashierPage = await cashierContext.newPage();
  await signIn(cashierPage, cashier.email, cashier.password);
  await cashierPage.goto('/admin/menu');
  await expect(cashierPage.getByRole('button', { name: 'Add to favourites' })).toHaveCount(0);
  const putRes = await cashierPage.request.put(`/api/admin/menu/items/${itemB.id}/favorite`, { data: { isFavorite: false } });
  expect(putRes.status()).toBe(403);
  await cashierContext.close();

  // Clean up: unstar removes Favourites chip.
  await ownerPage.goto('/admin/menu');
  await ownerPage.locator('#menu-search').fill(dishB);
  await ownerPage.getByRole('row', { name: new RegExp(dishB) }).getByRole('button', { name: 'Remove from favourites' }).click();
  await expect(ownerPage.getByRole('row', { name: new RegExp(dishB) }).getByRole('button', { name: 'Add to favourites' })).toBeVisible();
  await ownerPage.goto('/pos');
  await expect(ownerPage.getByRole('button', { name: '★ Favourites' })).toBeHidden();
  await ownerPage.close();
});
