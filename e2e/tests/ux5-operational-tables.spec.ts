import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid, uniquePhone } from './support/pos';

// UX5: Reservations, Stock, Customers and Expenses render stacked phone cards cleanly without sideways overflow.
test('UX5 operational tables fit on a 390px phone screen without horizontal overflow', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const guestName = `Ux5 LongGuestNameForPhoneCardCheck-${id}`;
  const stockName = `Ux5 LongStockIngredientName-${id}`;
  const loyaltyName = `Ux5 LongLoyaltyMember-${id}`;
  const expenseNote = `Ux5 LongVendorSupplyNoteWithoutSpaces_${id}`;

  await ok(await api.post('/api/reservations', {
    data: { customerName: guestName, phone: uniquePhone('9'), people: 4, date, time: '20:30', note: `Ux5 window table ${id}` },
  }));
  await ok(await api.post('/api/stock', { data: { name: stockName, unit: 'kg', quantity: 5, lowLevel: 2 } }));
  await ok(await api.post('/api/customers', { data: { name: loyaltyName, phone: uniquePhone('8'), consent: true } }));
  await ok(await api.post('/api/expenses', { data: { category: 'Milk', amount: 150, paidFrom: 'Other', note: expenseNote } }));

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await signIn(phone);

  await phone.goto('/reservations');
  const resRow = phone.getByRole('row', { name: new RegExp(guestName) });
  await expect(resRow).toBeVisible();
  await expect(resRow.getByRole('button', { name: new RegExp(`Seat ${guestName}`) })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await phone.goto('/stock');
  await expect(phone.getByRole('row', { name: new RegExp(stockName) })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await phone.goto('/customers');
  await phone.locator('#cust-search').fill(loyaltyName);
  await expect(phone.getByRole('row', { name: new RegExp(loyaltyName) })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await phone.goto('/expenses');
  await expect(phone.getByRole('row', { name: new RegExp(expenseNote) })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await phone.close();
});
