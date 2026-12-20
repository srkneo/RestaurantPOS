// RTL11b (Mahesh, 15 Dec 2026): grocery offer helpers. The server works the offer out again on every bill
// (RetailOffers.SavingOf); these give the owner's form and the counter the same answers.
import { money2, isLoose } from './retailBill';

export const BUY_GET = 'buyget';
export const MULTI = 'multi';
export const MAX_PIECES = 99;

// What the offer takes off one line. Only whole pieces count.
export function offerSaving(offer, price, quantity) {
  const p = Number(price);
  const q = Math.trunc(Number(quantity));
  if (!offer || !(p > 0) || !(q > 0)) return 0;
  if (offer.kind === BUY_GET && offer.buy > 0 && offer.free > 0) {
    return money2(p * Math.trunc(q / (offer.buy + offer.free)) * offer.free);
  }
  if (offer.kind === MULTI && offer.buy > 1 && offer.price != null) {
    const each = money2(money2(p * offer.buy) - Number(offer.price));
    return each > 0 ? money2(Math.trunc(q / offer.buy) * each) : 0;
  }
  return 0;
}

// RTL11c: the cart lines with their offer worked out, for the counter's live total and the offer shown on each line.
export const withOffers = (lines, byProduct) => lines.map((l) => {
  const offer = byProduct?.[l.productId] ?? null;
  const saving = offerSaving(offer, l.price, l.quantity);
  return saving > 0 ? { ...l, offerName: offer.name, offerSaving: saving } : { ...l, offerName: null, offerSaving: 0 };
});

// The offers that are on, by product id (the counter reads /api/retail/offers once).
export const offersByProduct = (offers) => {
  const map = {};
  for (const offer of offers ?? []) if (offer.isActive !== false && !(offer.productId in map)) map[offer.productId] = offer;
  return map;
};

// The deal in words: { key, values } for t().
export function dealOf(offer) {
  if (offer.kind === BUY_GET) return { key: 'retail.offers.dealBuyGet', values: { buy: offer.buy, free: offer.free } };
  return { key: 'retail.offers.dealMulti', values: { buy: offer.buy, price: money2(Number(offer.price)).toFixed(2) } };
}

const wholeIn = (text, min, max) => {
  const raw = String(text ?? '').trim();
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
};

// The body for POST/PUT, or { error, values } with the key of the message to show. Mirrors RetailOffers.Check.
export function offerBody(form, product) {
  const name = String(form.name ?? '').trim();
  if (name === '' || name.length > 60) return { error: 'retail.offers.nameNeeded' };
  if (!product) return { error: 'retail.offers.pickProduct' };
  if (isLoose(product.unit)) return { error: 'retail.offers.loose' };
  const isActive = form.isActive !== false;
  if (form.kind === BUY_GET) {
    const buy = wholeIn(form.buy, 1, MAX_PIECES);
    const free = wholeIn(form.free, 1, MAX_PIECES);
    if (buy === null || free === null) return { error: 'retail.offers.buyFreeRange' };
    return { body: { name, kind: BUY_GET, productId: product.id, buy, free, price: null, isActive } };
  }
  if (form.kind !== MULTI) return { error: 'retail.offers.pickKind' };
  const buy = wholeIn(form.buy, 2, MAX_PIECES);
  if (buy === null) return { error: 'retail.offers.multiRange' };
  const priceText = String(form.price ?? '').trim();
  const price = Number(priceText);
  if (priceText === '' || !Number.isFinite(price) || price <= 0 || money2(price) !== price) return { error: 'retail.offers.priceNeeded' };
  const now = money2(Number(product.sellingPrice) * buy);
  if (isActive && price >= now) return { error: 'retail.offers.priceTooHigh', values: { buy, now: now.toFixed(2) } };
  return { body: { name, kind: MULTI, productId: product.id, buy, free: 0, price, isActive } };
}
