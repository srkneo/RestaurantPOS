import { describe, expect, it } from 'vitest';
import { ANSWERS } from './answers';
import { mayOpen, maySee, pageOf } from './helpRules';

// HELP1: nobody reads about a page that is not in their menu. The shops here have the features that the sign-up gives them.
const RESTAURANT = 'tables kitchen-screen tokens reservations qr-ordering feedback loyalty stock recipes combos sell-by-weight shifts credit-notes tips expenses offers due advance-orders'.split(' ');
const GROCERY = ['retail', 'shifts', 'expenses', 'credit-notes'];
const who = (role, keys, more = {}) => ({ roles: [role], keys, has: (k) => !k || keys === null || keys.includes(k), pc: false, path: '/', ...more });
const seen = (person) => ANSWERS.filter((a) => maySee(a, person));

describe('HELP1 who sees which answer', () => {
  it('a grocery cashier sees the counter, and no kitchen, table or owner answer', () => {
    const cashier = who('cashier', GROCERY);
    expect(seen(cashier).length).toBeGreaterThan(40);
    seen(cashier).forEach((a) => {
      expect(`${a.id} ${a.for ?? ''}`).not.toMatch(/ (.* )?(food|tables|kitchen-screen|tokens|reservations|qr-ordering|recipes|pc)( |$)/);
      if (a.roles) expect(a.roles.split(' ')).toContain('cashier');
    });
    expect(maySee({ id: 'x', for: 'retail' }, cashier)).toBe(true);
    expect(maySee({ id: 'x', to: '/kitchen' }, cashier)).toBe(false);
    expect(maySee({ id: 'x', to: '/admin/staff' }, cashier)).toBe(false);
  });

  it('a restaurant waiter sees tables, and nothing of the grocery counter or of the owner', () => {
    const waiter = who('waiter', RESTAURANT);
    expect(seen(waiter).length).toBeGreaterThan(40);
    seen(waiter).forEach((a) => {
      expect((a.for ?? '').split(' ')).not.toContain('retail');
      if (a.roles) expect(a.roles.split(' ')).toContain('waiter');
      if (a.to) expect(mayOpen(pageOf(a, waiter), waiter)).toBe(true);
    });
    expect(maySee({ id: 'x', to: '/admin/billing' }, waiter)).toBe(false);
  });

  it('the owner of a restaurant sees the pages of the owner, but no feature that is off', () => {
    const owner = who('admin', RESTAURANT.filter((k) => k !== 'qr-ordering'));
    expect(maySee({ id: 'x', to: '/admin/staff' }, owner)).toBe(true);
    expect(maySee({ id: 'x', for: 'qr-ordering' }, owner)).toBe(false);
    expect(maySee({ id: 'x', for: 'retail' }, owner)).toBe(false);
    expect(maySee({ id: 'x', for: 'food !qr-ordering' }, owner)).toBe(true);
    expect(maySee({ id: 'x', for: 'food !stock' }, owner)).toBe(false);
    expect(maySee({ id: 'x', for: 'food !stock' }, who('admin', null))).toBe(false);
    expect(maySee({ id: 'x', to: '/retail/products' }, owner)).toBe(false);
  });

  it('answers about the shop PC show only there, and the ones about the website only on the website', () => {
    const [cloud, pc] = [who('admin', RESTAURANT), who('admin', RESTAURANT, { pc: true })];
    const ids = (person) => seen(person).map((a) => a.id);
    const forPc = ANSWERS.filter((a) => (a.for ?? '').split(' ').includes('pc')).map((a) => a.id);
    const forCloud = ANSWERS.filter((a) => (a.for ?? '').split(' ').includes('cloud')).map((a) => a.id);
    expect(forPc.length).toBeGreaterThan(5);
    expect(ids(cloud).filter((id) => forPc.includes(id))).toEqual([]);
    expect(ids(pc).filter((id) => forCloud.includes(id))).toEqual([]);
    // Not known yet: neither, so nobody reads the wrong one.
    expect(maySee({ id: 'x', for: 'pc' }, who('admin', RESTAURANT, { pc: null }))).toBe(false);
    expect(maySee({ id: 'x', for: 'cloud' }, who('admin', RESTAURANT, { pc: null }))).toBe(false);
  });

  it('without the list of features, the counter answers show only on the pages of the counter', () => {
    expect(maySee({ id: 'x', for: 'retail' }, who('cashier', null, { path: '/retail/billing' }))).toBe(true);
    expect(maySee({ id: 'x', for: 'retail' }, who('cashier', null, { path: '/pos' }))).toBe(false);
    expect(maySee({ id: 'x', for: 'food' }, who('cashier', null, { path: '/pos' }))).toBe(true);
  });

  it('takes the first page that the person may open', () => {
    const answer = { id: 'x', to: '/admin/menu /retail/products' };
    expect(pageOf(answer, who('admin', RESTAURANT))).toBe('/admin/menu');
    expect(pageOf(answer, who('admin', GROCERY))).toBe('/retail/products');
    expect(pageOf({ id: 'x' }, who('admin', GROCERY))).toBeUndefined();
  });
});
