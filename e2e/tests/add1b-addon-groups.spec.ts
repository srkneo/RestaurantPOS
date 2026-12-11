import { test, expect } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// ADD1b (Mahesh, 10 Dec, seen in Petpooja): the owner makes a shared Toppings group (up to 3) with Large prices on the
// Menu page and puts it on 2 pizzas; the POS dialog follows the rule and the bill uses the Large prices.
test('ADD1b shared Toppings group with size prices: Large with 2 toppings is billed at the Large prices', async ({ page }) => {
  const api = await ownerApi();
  const id = uid();
  const group = `Toppings ${id}`;
  const category = await addCategory(api, `Add1b Pizzas ${id}`);
  const sizes = { variants: [{ name: 'Regular', price: 250 }, { name: 'Large', price: 350 }], addOns: [] };
  const farmhouse = await addItem(api, { name: `Add1b Farmhouse ${id}`, price: 250, taxRate: 0, categoryId: category.id });
  const margherita = await addItem(api, { name: `Add1b Margherita ${id}`, price: 250, taxRate: 0, categoryId: category.id });
  await ok(await api.put(`/api/admin/menu/items/${farmhouse.id}/options`, { data: sizes }));
  await ok(await api.put(`/api/admin/menu/items/${margherita.id}/options`, { data: sizes }));

  // Owner: the group is made once on the Menu page.
  await signIn(page);
  await page.goto('/admin/menu');
  await page.getByRole('button', { name: 'Manage add-on groups' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '+ New group' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Group name', { exact: true }).fill(group);
  await editor.getByLabel('Min choices', { exact: true }).fill('0');
  await editor.getByLabel('Max choices', { exact: true }).fill('3');
  await editor.getByLabel('Size names (optional)', { exact: true }).fill('Regular, Large');
  const rows = [['Olives', '20', '40'], ['Corn', '20', '30'], ['Onion', '15', ''], ['Paneer', '30', '']];
  for (let n = 0; n < rows.length; n += 1) {
    if (n > 0) await editor.getByRole('button', { name: '+ Add choice' }).click();
    await editor.getByLabel(`Choice ${n + 1}: name`, { exact: true }).fill(rows[n][0]);
    await editor.getByLabel(`Choice ${n + 1}: price`, { exact: true }).fill(rows[n][1]);
    if (rows[n][2]) await editor.getByLabel(`Choice ${n + 1}: Large price`, { exact: true }).fill(rows[n][2]);
  }
  const [saved] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/admin/menu/addon-groups') && r.request().method() === 'POST'),
    editor.getByRole('button', { name: 'Save' }).click(),
  ]);
  expect(saved.status(), await saved.text()).toBe(201);
  const created = await saved.json();
  const list = page.getByRole('dialog');
  await expect(list.getByText(group, { exact: true })).toBeVisible();
  await list.getByRole('button', { name: 'Close' }).click();

  // Owner ticks it on the Farmhouse under Sizes & extras; the Margherita gets it through the API.
  await page.getByLabel('Search items').fill(`Add1b Farmhouse ${id}`);
  const row = page.getByRole('row', { name: new RegExp(`Add1b Farmhouse ${id}`) });
  await row.getByRole('button', { name: 'More' }).click();
  await row.getByRole('button', { name: 'Sizes & extras', exact: true }).click();
  const options = page.getByRole('dialog');
  await options.getByRole('checkbox', { name: `${group} · Up to 3` }).click();
  const [linked] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith(`/api/admin/menu/items/${farmhouse.id}/addon-groups`) && r.request().method() === 'PUT'),
    options.getByRole('button', { name: 'Save' }).click(),
  ]);
  expect(linked.status(), await linked.text()).toBe(200);
  await ok(await api.put(`/api/admin/menu/items/${margherita.id}/addon-groups`, { data: { groupIds: [created.id] } }));
  const shared = await ok(await api.get(`/api/admin/menu/addon-groups/${created.id}`));
  expect(shared.usedBy).toBe(2);

  // POS: Large with Olives and Corn. A 4th topping cannot be ticked.
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(`Add1b Asha ${id}`);
  // The pizza opens the dialog, so search by hand and leave the search filled (see addOnPos).
  await page.getByLabel('Search menu').fill(`Add1b Margherita ${id}`);
  await page.getByRole('button', { name: `Add Add1b Margherita ${id}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Large/ }).click();
  await expect(dialog.getByRole('button', { name: 'Olives + ₹40.00' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Olives + ₹40.00' }).click();
  await dialog.getByRole('button', { name: 'Corn + ₹30.00' }).click();
  await dialog.getByRole('button', { name: 'Onion + ₹15.00' }).click();
  await expect(dialog.getByRole('button', { name: 'Paneer + ₹30.00' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Onion + ₹15.00' }).click();
  await expect(dialog.getByRole('button', { name: 'Paneer + ₹30.00' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Add · ₹420.00' }).click();
  await expect(page.getByText(`Add1b Margherita ${id} (Large)`).first()).toBeVisible();

  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByText(/Order placed\. Token \d+/).last()).toBeVisible();
  await page.getByRole('button', { name: 'Bill & pay' }).click();
  const bill = page.getByRole('dialog');
  await bill.getByRole('button', { name: 'Make bill' }).click();
  await expect(bill.getByText('₹420.00').first()).toBeVisible();
});

test('ADD1b the server refuses a Large pizza with 4 toppings', async () => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `Add1b Limit ${id}`);
  const pizza = await addItem(api, { name: `Add1b Veggie ${id}`, price: 200, taxRate: 0, categoryId: category.id });
  const created = await ok(await api.post('/api/admin/menu/addon-groups', {
    data: {
      name: `Limit ${id}`, minChoices: 0, maxChoices: 3,
      choices: ['Olives', 'Corn', 'Onion', 'Paneer'].map((name) => ({ name, price: 10 })),
    },
  }));
  await ok(await api.put(`/api/admin/menu/items/${pizza.id}/addon-groups`, { data: { groupIds: [created.id] } }));
  const res = await api.post('/api/orders', {
    data: {
      orderType: 'Takeaway', customerName: `Add1b Ravi ${id}`, clientOrderId: crypto.randomUUID(),
      items: [{ menuItemId: pizza.id, quantity: 1, choiceIds: created.choices.map((c: { id: number }) => c.id) }],
    },
  });
  const text = await res.text();
  expect(res.status(), text).toBe(400);
  expect(text).toContain(`Choose at most 3 Limit ${id} for Add1b Veggie ${id}.`);
});
