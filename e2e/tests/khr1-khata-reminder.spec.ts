import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { groceryShop } from './support/grocery';

// KHR1 (owner, 23 Dec 2026): the owner reminds a khata customer; the customer sees the own khata behind the link without signing in.
test('KHR1-01 remind a customer and open the khata behind the link', async ({ browser }) => {
  const shop = await groceryShop('Reminder Kirana', { customers: true });
  const billing = await ok(await shop.api.get('/api/admin/billing-settings'));
  await ok(await shop.api.put('/api/admin/billing-settings', { data: { ...billing, upiId: 'reminder@okaxis', upiName: 'Reminder Kirana' } }));
  const customer = (await ok(await shop.api.get('/api/retail/khata/customers'))).find((c: { phone: string | null }) => c.phone);
  await ok(await shop.api.post('/api/retail/sales', { data: { lines: [{ productId: shop.p.salt.id, quantity: 2 }], khata: 50, customerId: customer.id } }));

  const page = await (await browser.newContext()).newPage();
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/khata');
  await page.getByRole('button', { name: `Remind ${customer.name}` }).click();
  const message = page.getByLabel('Message');
  await expect(message).toHaveValue(/₹50\.00 is due on your khata/);
  // The test address is no address on the internet, so the message has the UPI ID and no link.
  await expect(message).toHaveValue(/reminder@okaxis/);
  await expect(page.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', new RegExp(`wa\\.me/91${customer.phone}`));
  await page.getByRole('button', { name: 'Close' }).last().click();
  await ok(await shop.api.post(`/api/retail/khata/customers/${customer.id}/reminded`));
  await page.reload();
  await page.getByRole('button', { name: `Remind ${customer.name}` }).click();
  await expect(page.getByText(/^Reminded last on/)).toBeVisible();

  const { token } = await ok(await shop.api.get(`/api/retail/khata/customers/${customer.id}/reminder`));
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/bill/khata/${token}`);
  await expect(guest.getByTestId('public-khata-owes')).toHaveText('₹50.00');
  await expect(guest.getByRole('link', { name: 'Pay by UPI' })).toHaveAttribute('href', /^upi:\/\/pay\?pa=reminder@okaxis/);
  const qr = guest.getByRole('img', { name: 'UPI QR code to pay ₹50.00' });
  await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await ok(await shop.api.post(`/api/retail/khata/customers/${customer.id}/payments`, { data: { amount: 50, mode: 'upi' } }));
  await guest.reload();
  await expect(guest.getByText(/nothing is due on your khata/)).toBeVisible();
});
