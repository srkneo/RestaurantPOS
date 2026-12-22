import { test, expect, request } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, PLATFORM_EMAIL, PLATFORM_PASSWORD, ok, pageAs, uid } from './support/pos';

// LCH1b: the launch offer on the pricing, signup, subscription and platform pages. The E2E stack opens 1000 places at the
// normal full price (docker-compose.yml), so other price tests keep seeing ₹500 and this test always finds a place.
function formatDay(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

test('LCH1b a self-signup gets the launch offer and the platform owner sees it', async ({ browser, page }) => {
  const id = uid();
  const bizName = `Lch1b Cafe ${id}`;
  const ownerEmail = `lch1b-${id}@e2e.local`;

  await page.goto('/pricing');
  await expect(page.getByRole('note')).toContainText('Launch offer');
  await expect(page.getByRole('note')).toContainText('businesses that start paying');
  await expect(page.getByRole('note')).toContainText('places left');

  const anon = await request.newContext({ baseURL: BASE_URL });
  let until = '';
  try {
    const res = await ok(await anon.post('/api/signup', {
      data: { restaurantName: bizName, ownerName: 'Kiran Patel', ownerEmail, ownerPhone: `9${String(Date.now()).slice(-9)}`, ownerPassword: OWNER_PASSWORD },
    }));
    expect(res.launchOfferUntil).toBeTruthy();
    until = res.launchOfferUntil;
  } finally {
    await anon.dispose();
  }

  const owner = await pageAs(browser, ownerEmail, OWNER_PASSWORD);
  await owner.goto('/admin/subscription');
  await expect(owner.getByTestId('launch-offer')).toContainText(`Launch offer price until ${formatDay(until)}`);
  await expect(owner.getByTestId('launch-offer')).toContainText('Your first payment keeps this price for you.');

  // A business owner may not read the platform's launch offer list.
  expect((await owner.request.get('/api/platform/launch-offer')).status()).toBe(403);

  const platform = await pageAs(browser, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await platform.goto('/platform');
  const line = platform.getByRole('region', { name: 'Launch offer' });
  await expect(line).toContainText('places left');
  await line.getByText('Who has it').click();
  await expect(line.getByText(`${bizName}, until ${formatDay(until)} · Not paid yet`)).toBeVisible();
});
