// DLV1b (Mahesh, 13 Dec 2026): the same checks the server makes for a delivery order (DeliveryRules.cs), so the POS can
// say what is missing before it sends anything.

// A mobile in India: 10 digits starting 6 to 9, after dropping spaces, dashes, +91, 91 or a leading 0. Null when it is not one.
export function deliveryMobile(phone) {
  let digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

// The address on one line with single spaces, 5 to 300 characters.
export function deliveryAddressOk(address) {
  const text = String(address ?? '').trim().split(/\s+/).join(' ');
  return text.length >= 5 && text.length <= 300;
}

export function deliveryReady({ customerName, customerPhone, deliveryAddress }) {
  return Boolean(String(customerName ?? '').trim()) && deliveryMobile(customerPhone) !== null && deliveryAddressOk(deliveryAddress);
}
