import { APIRequestContext, APIResponse, Browser, BrowserContext, Page, expect, request, test } from '@playwright/test';

// Shared helpers for the 1.9 end-to-end tests. Test data is made through the API (fast), the checks go through the screens.
export const BASE_URL = process.env.BASE_URL ?? 'http://localhost:8080';
export const OWNER_EMAIL = process.env.E2E_EMAIL ?? 'admin@pos.local';
export const OWNER_PASSWORD = process.env.E2E_PASSWORD ?? 'ChangeMe#12345';
export const PLATFORM_EMAIL = process.env.E2E_PLATFORM_EMAIL ?? 'platform-e2e@pos.local';
export const PLATFORM_PASSWORD = process.env.E2E_PLATFORM_PASSWORD ?? 'Platform#E2E12345';
export const STAFF_PASSWORD = 'Test#1234';
export const MANAGER_PIN = '4321';

// Unique suffix so tests never collide with each other or with earlier runs.
// Time + random part: Date.now() alone collides between parallel workers. Same length as before (11 characters).
export const uid = () => `${Date.now().toString(36).slice(-5)}${crypto.randomUUID().replace(/-/g, '').slice(0, 6)}`;

// Unique 10-digit mobile number starting with the given digit (6-9).
export const uniquePhone = (first = '9') =>
  first + String(parseInt(crypto.randomUUID().replace(/-/g, '').slice(0, 12), 16) % 1_000_000_000).padStart(9, '0');

// FLAKY5 (24 Dec 2026): what a helper opens is closed when the next spec file opens something. Before, a full run had more than 500
// sign-ins and windows open at test 480, everything got slow and now and then a test ran out of time.
const opened: Array<{ file: string; close: () => Promise<void> }> = [];
export async function closeWithFile<T extends APIRequestContext | BrowserContext>(context: T): Promise<T> {
  const { file } = test.info();
  const old = opened.filter((o) => o.file !== file);
  opened.splice(0, opened.length, ...opened.filter((o) => o.file === file), { file, close: () => ('newPage' in context ? context.close() : context.dispose()) });
  await Promise.all(old.map((o) => o.close().catch(() => undefined)));
  return context;
}

export const newApi = async (): Promise<APIRequestContext> => closeWithFile(await request.newContext({ baseURL: BASE_URL }));

export async function signIn(page: Page, email = OWNER_EMAIL, password = OWNER_PASSWORD) {
  // Also the windows a spec opens itself and signs in to.
  await closeWithFile(page.context());
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

export async function pageAs(browser: Browser, email = OWNER_EMAIL, password = OWNER_PASSWORD) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, password);
  return page;
}

export async function ok(res: APIResponse) {
  const text = await res.text();
  expect(res.ok(), `${res.url()} -> ${res.status()} ${text}`).toBeTruthy();
  return text ? JSON.parse(text) : null;
}

export async function ownerApi(): Promise<APIRequestContext> {
  const api = await newApi();
  await ok(await api.post('/api/auth/login', { data: { email: OWNER_EMAIL, password: OWNER_PASSWORD } }));
  return api;
}

export async function platformApi(): Promise<APIRequestContext> {
  const api = await newApi();
  await ok(await api.post('/api/auth/login', { data: { email: PLATFORM_EMAIL, password: PLATFORM_PASSWORD } }));
  return api;
}

export async function addCategory(api: APIRequestContext, name: string, extra: Record<string, unknown> = {}) {
  return ok(await api.post('/api/admin/menu/categories', { data: { name, sortOrder: 50, isActive: true, ...extra } }));
}

export async function addItem(api: APIRequestContext, data: Record<string, unknown>) {
  return ok(await api.post('/api/admin/menu/items', {
    data: { description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 50, ...data },
  }));
}

export async function addStation(api: APIRequestContext, name: string) {
  return ok(await api.post('/api/admin/menu/stations', { data: { name, sortOrder: 50, isActive: true } }));
}

export async function addStaff(api: APIRequestContext, role: string, displayName: string) {
  const email = `${role}-${uid()}@test.local`;
  const staff = await ok(await api.post('/api/staff', { data: { email, displayName, role, password: STAFF_PASSWORD, isDevice: false } }));
  return { ...staff, email, password: STAFF_PASSWORD };
}

export async function setPin(api: APIRequestContext, staffId: string, pin = MANAGER_PIN) {
  await ok(await api.put(`/api/staff/${staffId}/pin`, { data: { pin } }));
}

// Every POS item click searches first: other specs add many menu items, so an item can be scrolled away or covered.
// Items that open a dialog (sizes, add-ons) are searched by hand in the spec, because the search cannot be cleared while the dialog is open.
export async function addOnPos(page: Page, name: string) {
  const search = page.getByLabel('Search menu');
  await search.fill(name);
  await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
  await search.fill('');
}

// Takeaway order from the POS screen (no table needed). Returns the token number.
export async function placeTakeaway(page: Page, customer: string, items: string[]) {
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(customer);
  for (const name of items) await addOnPos(page, name);
  await page.getByRole('button', { name: 'Place order' }).click();
  return placedToken(page);
}

export async function placedToken(page: Page) {
  const placed = page.getByText(/Order placed\. Token \d+/).last();
  await expect(placed).toBeVisible();
  return /Token (\d+)/.exec((await placed.textContent()) ?? '')?.[1] ?? '';
}

export const ticket = (kitchen: Page, token: string) => kitchen.getByRole('article', { name: `Token ${token}`, exact: true });

// India time, hours from now, as HH:MM (for time-based menu tests).
export function istTime(hoursFromNow: number, minute = 0) {
  const h = (new Date(Date.now() + 5.5 * 3600e3).getUTCHours() + hoursFromNow + 24) % 24;
  return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
