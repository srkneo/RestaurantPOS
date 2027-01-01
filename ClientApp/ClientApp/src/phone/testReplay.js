// The same day on the phone as on the server. server-day.json, server-khata.json and server-bills.json hold what was sent to the server and what it answered.
import { expect } from 'vitest';
import { save } from './store.js';
import { openShop } from './testShop.js';

const LEFT_OUT = new Set(['generatedAt', 'at', 'openedAt', 'closedAt', 'id', 'traceId', 'requestId', 'type', 'billId', 'orderId', 'menuItemId', 'customerId', 'dueAt',
  'oldestAt', 'consentAt', 'issuedAt', 'paidAt', 'receivedAt', 'createdAt', 'shareToken', 'voidedAt', 'voidApprovedBy', 'outletId', 'photoVersion', 'partItemId', 'approvedBy', 'customerSince', 'by', 'stockItemId', 'batchId', 'since', 'scheduledFor', 'releasedAt', 'productId', 'createdBy', 'saleId', 'userId', 'retailPurchaseId', 'countId', 'token']);
const YES_OR_NO = ['correctsId', 'dueCustomerId', 'variantId', 'categoryId', 'creditedAt', 'lastVisitAt', 'tableId', 'readyAt', 'kitchenOrderId', 'stationId', 'calledAt', 'defaultMenuId', 'discountId', 'retailSaleId', 'sentAt', 'postedAt'];
const COUNTED = ['addOnIds', 'choiceIds', 'groupIds', 'menuItemIds', 'categoryIds'];
const clean = (v) => {
  if (Array.isArray(v)) return v.map(clean);
  if (v === null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !LEFT_OUT.has(k)).map(([k, x]) => [k, k === 'billDate' ? x.slice(0, 10) : YES_OR_NO.includes(k) ? Boolean(x) : COUNTED.includes(k) && x ? x.length : clean(x)]));
};

export async function emptyShop(at) {
  const shop = await openShop({ at });
  shop.db.run('DELETE FROM item');
  shop.db.run('DELETE FROM category');
  save(shop.db, 'owner', { name: 'Rec Owner' });
  return shop;
}

// The answers of earlier steps are used by name: {b1.id} in an address, "$b1.version" in what is sent.
// "@90" is the time in 90 minutes. { "...": "$set" } takes over everything of an earlier answer.
// A file is written as its first bytes and its size: { start: [255, 216, 255], size: 307200 }.
const fileOf = ({ start, size }) => Buffer.concat([Buffer.from(start), Buffer.alloc(size - start.length, 7)]).toString('base64');

export function sameAsServer({ call, clock, errors }, steps) {
  const got = {};
  const at = (path) => path.split('.').reduce((v, k) => v[k], got);
  const fill = (v) => {
    if (typeof v === 'string' && v.startsWith('$')) return at(v.slice(1));
    if (typeof v === 'string' && /^@\d+$/.test(v)) return new Date(clock.now.getTime() + Number(v.slice(1)) * 60000).toISOString();
    if (Array.isArray(v)) return v.map(fill);
    if (v?.start) return fileOf(v);
    return v && typeof v === 'object' ? Object.assign({}, ...Object.entries(v).map(([k, x]) => (k === '...' ? fill(x) : { [k]: fill(x) }))) : v;
  };
  steps.forEach((s, i) => {
    if (s.method === 'NEXTDAY') { clock.now = new Date(clock.now.getTime() + 86400000); return; }
    clock.now = new Date(clock.now.getTime() + 100);
    const { status, body } = call(s.method, s.url.replace(/\{([^}]+)\}/g, (_, path) => at(path)), fill(s.body));
    if (s.name) got[s.name] = body;
    const what = `${i} ${s.method} ${s.url}`;
    expect([what, status]).toEqual([what, s.status]);
    if (!('answer' in s)) return;
    if (s.file) {
      expect([what, body.file]).toEqual([what, s.file]);
      // A price sheet begins its rows with the number of the product, which is another one here.
      const same = (v) => (what.includes('price-sheet') ? v.replace(/^\d+,/gm, 'n,') : v);
      expect(typeof s.answer === 'string' ? same(body.text) : JSON.parse(body.text)).toEqual(typeof s.answer === 'string' ? same(s.answer) : s.answer);
    } else expect([what, clean(body)]).toEqual([what, clean(s.answer)]);
  });
  expect(errors).toEqual([]);
}
