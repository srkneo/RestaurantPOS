// P7-05b (Mahesh, 15 Dec 2026): helpers for grocery credit notes. Every return is a credit note against its bill, with
// its own number per outlet and financial year (CN/26-27/1). The server works out the GST; the screen only shows it.

export const creditNoteUrl = (id) => `/api/retail/returns/${id}/credit-note`;

export const creditNotesCsvUrl = (range) => `/api/retail/returns/credit-notes/csv?from=${range.from}&to=${range.to}`;

// The way the money went back, as the key of its words (cash when the server sends something new).
export const refundKey = (refund) => `retail.returns.refund.${['cash', 'upi', 'khata'].includes(refund) ? refund : 'cash'}`;

// Quantity as the bill prints it: 3 decimals for loose goods, whole numbers for pieces and packs.
export const noteQty = (line) => (line.unit === 'kg' || line.unit === 'litre' ? Number(line.quantity).toFixed(3) : String(Number(line.quantity)));

// The GST rows to print: only rates with tax on them, so a no-GST return prints none.
export const taxRows = (note) => (note?.taxes ?? []).filter((row) => Number(row.cgst) + Number(row.sgst) > 0);
