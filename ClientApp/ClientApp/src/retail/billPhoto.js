// SBP1: helpers for a supplier bill read from photos.
import { shrinkImage } from '../admin/menuScan';

export const MAX_PHOTOS = 4;
// Small print on a paper bill needs a larger picture than a menu does.
const LONGEST_SIDE = 2400;

export async function photoForm(files) {
  const form = new FormData();
  for (const file of files) form.append('photos', await shrinkImage(file, LONGEST_SIDE));
  return form;
}

const text = (value) => (value === undefined || value === null ? '' : String(value));

// A line of the bill form from what the photo says; what is not on the photo stays as the product has it.
export function photoLine(line, read) {
  return {
    ...line,
    quantity: text(read.quantity),
    costPrice: text(read.rate),
    ...(read.mrp ? { mrp: text(read.mrp) } : {}),
    ...(read.gstRate === null || read.gstRate === undefined ? {} : { gstRate: text(read.gstRate) }),
    ...(read.batchNo ? { batchNo: read.batchNo } : {}),
    ...(read.expiryDate ? { expiryDate: read.expiryDate } : {}),
  };
}

// The same product twice on one bill is one line: the quantities together, at the average price.
export function joinLine(lines, line) {
  const at = lines.findIndex((l) => l.productId === line.productId);
  if (at < 0) return [...lines, line];
  const old = lines[at];
  const [a, b] = [Number(old.quantity), Number(line.quantity)];
  const cost = (a * Number(old.costPrice) + b * Number(line.costPrice)) / (a + b);
  if (!Number.isFinite(cost)) return lines;
  const joined = { ...old, quantity: String(Math.round((a + b) * 1000) / 1000), costPrice: String(Math.round(cost * 100) / 100) };
  return lines.map((l, i) => (i === at ? joined : l));
}

// The top of the bill form; what the photo does not show stays as typed.
export function photoHead(form, bill) {
  const taxed = (bill.lines ?? []).some((l) => l.gstRate > 0);
  return {
    ...form,
    supplier: bill.supplier || form.supplier,
    billNo: bill.billNo || form.billNo,
    billDate: bill.billDate || form.billDate,
    ...(bill.gstin ? { supplierGstin: bill.gstin, hasGst: taxed } : {}),
  };
}
