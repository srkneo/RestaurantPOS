// P6-05b (Mahesh, 15 Dec 2026): the owner's price rules on grocery products. A rule lowers the price of one product
// (a fixed price or a percent off the MRP), or of every product in a category or of a brand (a percent off the MRP), for
// all days or between two days. Rules only lower prices; the server (RetailPriceRules) works out today's price.
import { money2 } from './retailBill';

export const FOR_PRODUCT = 'product';
export const FOR_CATEGORY = 'category';
export const FOR_BRAND = 'brand';
export const FIXED = 'fixed';
export const PERCENT = 'percent';
export const MAX_PERCENT = 90;
export const STATES = ['on', 'later', 'ended', 'off'];

export const BLANK_RULE = {
  name: '', scope: FOR_PRODUCT, category: '', brand: '', kind: PERCENT, price: '', percent: '', startsOn: '', endsOn: '', isActive: true,
};

// The price the counter charges for a product today: the rule price when a rule lowers it, else the selling price.
export const priceToday = (product) => Number(product.todayPrice ?? product.sellingPrice);

const text = (value) => String(value ?? '').trim();

export const formOfRule = (r) => ({
  name: r.name, scope: r.scope, category: r.category ?? '', brand: r.brand ?? '', kind: r.kind,
  price: r.price == null ? '' : String(r.price), percent: r.percent == null ? '' : String(r.percent),
  startsOn: r.startsOn ?? '', endsOn: r.endsOn ?? '', isActive: r.isActive,
});

// The body for POST/PUT, or { error, values } with the key of the message to show. Mirrors RetailPriceRules.Check; the MRP
// and selling price checks run only when the product's prices are known (a product picked from the search).
export function ruleBody(form, product) {
  const name = text(form.name);
  if (name === '' || name.length > 60) return { error: 'retail.rules.nameNeeded' };
  const isActive = form.isActive !== false;
  const scope = form.scope;
  let category = null;
  let brand = null;
  if (scope === FOR_PRODUCT) {
    if (!product) return { error: 'retail.rules.pickProduct' };
  } else if (scope === FOR_CATEGORY) {
    category = text(form.category);
    if (category === '' || category.length > 60) return { error: 'retail.rules.categoryNeeded' };
  } else if (scope === FOR_BRAND) {
    brand = text(form.brand);
    if (brand === '' || brand.length > 100) return { error: 'retail.rules.brandNeeded' };
  } else {
    return { error: 'retail.rules.pickScope' };
  }
  let price = null;
  let percent = null;
  if (form.kind === FIXED) {
    if (scope !== FOR_PRODUCT) return { error: 'retail.rules.fixedOneProduct' };
    const raw = text(form.price);
    price = Number(raw);
    if (raw === '' || !Number.isFinite(price) || price <= 0 || money2(price) !== price) return { error: 'retail.rules.badPrice' };
    if (product.mrp != null && price > Number(product.mrp)) return { error: 'retail.rules.overMrp', values: { mrp: Number(product.mrp).toFixed(2) } };
    if (isActive && product.sellingPrice != null && price >= Number(product.sellingPrice)) {
      return { error: 'retail.rules.notLower', values: { price: Number(product.sellingPrice).toFixed(2) } };
    }
  } else if (form.kind === PERCENT) {
    const raw = text(form.percent);
    percent = Number(raw);
    if (raw === '' || !Number.isFinite(percent) || percent <= 0 || percent > MAX_PERCENT || money2(percent) !== percent) {
      return { error: 'retail.rules.badPercent', values: { max: MAX_PERCENT } };
    }
  } else {
    return { error: 'retail.rules.pickKind' };
  }
  const startsOn = text(form.startsOn) || null;
  const endsOn = text(form.endsOn) || null;
  if (startsOn && endsOn && endsOn < startsOn) return { error: 'retail.rules.badDays' };
  return {
    body: {
      name, scope, productId: scope === FOR_PRODUCT ? product.id : null, category, brand, kind: form.kind, price, percent, startsOn, endsOn, isActive,
    },
  };
}

// What the rule takes off, for the list.
export function dealOfRule(rule) {
  if (rule.kind === FIXED) return { key: 'retail.rules.dealFixed', values: { price: money2(Number(rule.price)).toFixed(2) } };
  return { key: 'retail.rules.dealPercent', values: { percent: Number(rule.percent) } };
}

// What the rule is for, for the list.
export function targetOfRule(rule) {
  if (rule.scope === FOR_CATEGORY) return { key: 'retail.rules.forCategory', values: { name: rule.category } };
  if (rule.scope === FOR_BRAND) return { key: 'retail.rules.forBrand', values: { name: rule.brand } };
  return { key: 'retail.rules.forProduct', values: { name: rule.productName ?? '' } };
}

// The days the rule runs, for the list (dates as the owner typed them, yyyy-mm-dd).
export function daysOfRule(rule) {
  if (rule.startsOn && rule.endsOn) return { key: 'retail.rules.daysFromTo', values: { from: rule.startsOn, to: rule.endsOn } };
  if (rule.startsOn) return { key: 'retail.rules.daysFrom', values: { from: rule.startsOn } };
  if (rule.endsOn) return { key: 'retail.rules.daysUntil', values: { to: rule.endsOn } };
  return { key: 'retail.rules.daysAll', values: {} };
}
