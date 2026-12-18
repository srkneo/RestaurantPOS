import { createHmac } from 'node:crypto';
import { expect, request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, ok, platformApi, uid } from './pos';

// 4E2E01: shared helpers for the end-to-end tests of the manual test plan (docs: pos-docs/manual-test-plan.md).
// Tests that change settings, tax mode or features use a fresh business, so the shared owner business stays as it was.

export interface Biz { id: number; name: string; email: string; api: APIRequestContext }

export async function apiAs(email: string, password: string): Promise<APIRequestContext> {
  const api = await request.newContext({ baseURL: BASE_URL });
  await ok(await api.post('/api/auth/login', { data: { email, password } }));
  return api;
}

// A new business made by the platform account, with its owner signed in on an API context.
// type is an outlet type key (restaurant, bakery, dairy, ...); capabilities, when given, makes it a custom business.
export async function newBusiness(prefix: string, opts: { type?: string; capabilities?: string[] } = {}): Promise<Biz> {
  const id = uid();
  const name = `${prefix} ${id}`;
  const email = `${prefix.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    const created = await ok(await platform.post('/api/platform/tenants', {
      data: { restaurantName: name, outletName: 'Main', ownerName: `${prefix} Owner`, ownerEmail: email, ownerPassword: OWNER_PASSWORD, outletType: opts.type ?? 'restaurant' },
    }));
    if (opts.capabilities) {
      await ok(await platform.put(`/api/platform/tenants/${created.id}/features`, { data: { outletType: 'custom', capabilities: opts.capabilities } }));
    }
    return { id: created.id, name, email, api: await apiAs(email, OWNER_PASSWORD) };
  } finally {
    await platform.dispose();
  }
}

// The message of a refused call: { message } or the joined errors of a ValidationProblem.
export async function errorOf(res: APIResponse): Promise<string> {
  const body = await res.json().catch(() => ({}));
  if (body?.message) return String(body.message);
  if (body?.errors) return Object.values(body.errors as Record<string, string[]>).flat().join(' ');
  return String(body?.detail ?? body?.title ?? '');
}

export async function expectRefused(res: APIResponse, status: number, text?: string | RegExp) {
  expect(res.status(), `${res.url()} should be refused`).toBe(status);
  if (text !== undefined) {
    const message = await errorOf(res);
    if (typeof text === 'string') expect(message).toContain(text);
    else expect(message).toMatch(text);
  }
}

// Settings PUTs need the whole object: read, merge, write. The response is returned unchecked so tests can assert refusals.
async function mergePut(api: APIRequestContext, url: string, patch: Record<string, unknown>) {
  const current = await ok(await api.get(url));
  return api.put(url, { data: { ...current, ...patch } });
}
export const putSettings = (api: APIRequestContext, patch: Record<string, unknown>) => mergePut(api, '/api/admin/settings', patch);
export const putBilling = (api: APIRequestContext, patch: Record<string, unknown>) => mergePut(api, '/api/admin/billing-settings', patch);
export const putStore = (api: APIRequestContext, patch: Record<string, unknown>) => mergePut(api, '/api/admin/store', patch);

export const GSTIN = '24AAACC1206D1ZM';

export async function category(api: APIRequestContext, name: string) {
  return ok(await api.post('/api/admin/menu/categories', { data: { name, sortOrder: 50, isActive: true } }));
}

export async function dish(api: APIRequestContext, categoryId: number, name: string, price: number, extra: Record<string, unknown> = {}) {
  return ok(await api.post('/api/admin/menu/items', {
    data: { name, price, categoryId, description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 50, ...extra },
  }));
}

export type Line = { menuItemId: number; quantity: number } & Record<string, unknown>;

export async function placeOrder(api: APIRequestContext, items: Line[], extra: Record<string, unknown> = {}) {
  return api.post('/api/orders', {
    data: { orderType: 'Takeaway', customerName: 'E2E Guest', clientOrderId: crypto.randomUUID(), items, ...extra },
  });
}

export async function order(api: APIRequestContext, items: Line[], extra: Record<string, unknown> = {}) {
  return (await ok(await placeOrder(api, items, extra))) as { orderId: number; tokenNumber: number; version: number };
}

export async function makeBill(api: APIRequestContext, orderId: number, data: Record<string, unknown> = {}) {
  return ok(await api.post(`/api/orders/${orderId}/bill`, { data }));
}

export async function payBill(api: APIRequestContext, bill: { id: number; amountDue: number; version: number }, method = 'Cash', amount = bill.amountDue) {
  return ok(await api.post(`/api/bills/${bill.id}/payments`, {
    data: { method, amount, tendered: method === 'Cash' ? amount : null, reference: null, version: bill.version },
  }));
}

export async function getBill(api: APIRequestContext, billId: number) {
  return ok(await api.get(`/api/bills/${billId}`));
}

// The 6-digit code an authenticator app shows for a base32 key (RFC 6238, SHA-1, 30 seconds). steps moves the clock.
export function totp(secret: string, steps = 0): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/[\s=]/g, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + steps));
  const hash = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = hash[hash.length - 1] & 0xf;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}
