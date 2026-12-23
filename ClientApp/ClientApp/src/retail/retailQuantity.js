import { isLoose } from './retailBill';

// KEY4 (23 Dec 2026): the quantity one press of the right (step 1) or left (step -1) arrow gives. Packs and pieces go by one;
// kg and litre by a quarter (250 g or 250 ml), to the next full quarter. Never below one step or above 9999.
export function stepQuantity(unit, quantity, step) {
  const size = isLoose(unit) ? 0.25 : 1;
  const at = Number(quantity) / size;
  const next = step > 0 ? Math.floor(at + 1e-9) + 1 : Math.ceil(at - 1e-9) - 1;
  return Math.min(9999, Math.max(1, next) * size);
}

// The row a press of Up or Down goes to in a list of buttons, staying on the first or last one.
export function moveRow(at, count, step) {
  return Math.min(count - 1, Math.max(0, at + step));
}
