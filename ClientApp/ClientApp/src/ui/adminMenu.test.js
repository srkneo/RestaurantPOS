import { describe, it, expect } from 'vitest';
import { adminMenuItems } from './adminMenu';

// FIX11: the Admin menu of the header. Licence only for the owner on a shop PC (licence required);
// never on the cloud server (required false) and never while the answer is not known yet.
const t = (key) => key;
const paths = (roles, licenceRequired) => adminMenuItems(roles, t, licenceRequired).map((i) => i.to);
const OWNER_SHOP_PC = ['/admin/setup', '/admin/staff', '/admin/store', '/admin/settings', '/admin/billing', '/admin/licence', '/admin/activity', '/account/security', '/account/feedback'];
const OWNER_CLOUD = ['/admin/setup', '/admin/staff', '/admin/store', '/admin/settings', '/admin/billing', '/admin/subscription', '/admin/activity', '/account/security', '/account/feedback'];
const OWNER_LOADING = OWNER_SHOP_PC.filter((p) => p !== '/admin/licence');

describe('Admin menu', () => {
  it('owner on a shop PC sees every entry with Licence and no Subscription', () => {
    expect(paths(['admin'], true)).toEqual(OWNER_SHOP_PC);
  });

  it('labels every entry with its nav text key', () => {
    expect(adminMenuItems(['admin'], t, true).map((i) => i.label)).toEqual(
      ['nav.setup', 'nav.staff', 'nav.store', 'nav.settings', 'nav.billing', 'nav.licence', 'nav.activity', 'nav.security', 'feed.title']);
  });

  it('owner on the cloud server sees Subscription instead of Licence', () => {
    expect(paths(['admin'], false)).toEqual(OWNER_CLOUD);
  });

  it('owner while the licence answer is not known yet has neither Licence nor Subscription', () => {
    expect(paths(['admin'], null)).toEqual(OWNER_LOADING);
    expect(paths(['admin'], undefined)).toEqual(OWNER_LOADING);
  });

  it('manager on the cloud gets Subscription and Sign-in security, never on a shop PC', () => {
    expect(paths(['manager'], true)).toEqual(['/account/security', '/account/feedback']);
    expect(paths(['manager'], false)).toEqual(['/admin/subscription', '/account/security', '/account/feedback']);
  });

  it('cashier, waiter, kitchen and platform get no Admin entries', () => {
    for (const role of ['cashier', 'waiter', 'kitchen', 'platform']) {
      expect(paths([role], true)).toEqual([]);
    }
  });

  it('owner who is also manager gets one Sign-in security entry and Licence on a shop PC', () => {
    expect(paths(['admin', 'manager'], true)).toEqual(OWNER_SHOP_PC);
  });
});
