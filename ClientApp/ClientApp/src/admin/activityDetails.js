// UI1: turns one audit row into readable text for the Activity log screen.
// Details is JSON text written by the server: { changes: { Field: [before, after] } }, { support: "..." },
// { approval: "..." } or any other object. Text that is not JSON is shown as it is.
const show = (value) => {
  if (value === null || value === undefined || value === '') return '–';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

// ACT1 (24 Dec 2026): settings are kept as one JSON text, so a single changed switch was shown as two pages of code.
// Only the settings that really changed are listed, in words: { "upiId": "a" } -> { "upiId": "b" } reads UPI ID: a → b.
const parts = (value) => {
  let data = value;
  if (typeof data === 'string' && data.trim().startsWith('{')) {
    try { data = JSON.parse(data); } catch { return null; }
  }
  return data !== null && typeof data === 'object' && !Array.isArray(data) ? data : null;
};
const settingName = (key) => typeName(key).replace(/\b(upi|gst|qr|kot|pin|id|url|mrp)\b/gi, (word) => word.toUpperCase());
const inWords = (value) => {
  if (value === true) return 'on';
  if (value === false) return 'off';
  return show(value);
};
const nothing = (value) => value === undefined || value === null || value === '' || value === false;

function changedParts(before, after) {
  const from = parts(before);
  const to = parts(after);
  if (!from || !to) return null;
  return [...new Set([...Object.keys(from), ...Object.keys(to)])]
    // A setting that did not exist before and is still off or empty was not changed by anyone.
    .filter((key) => JSON.stringify(from[key]) !== JSON.stringify(to[key]) && !(nothing(from[key]) && nothing(to[key])))
    .map((key) => (from[key] === undefined ? `${settingName(key)}: ${inWords(to[key])}` : `${settingName(key)}: ${inWords(from[key])} → ${inWords(to[key])}`));
}

export function describeDetails(details) {
  if (details === null || details === undefined || details === '') return '';
  let data;
  try {
    data = JSON.parse(details);
  } catch {
    return String(details);
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return show(data);
  if (data.changes && typeof data.changes === 'object' && !Array.isArray(data.changes)) {
    return Object.entries(data.changes).flatMap(([field, pair]) => {
      const [before, after] = Array.isArray(pair) ? pair : [null, pair];
      const inside = changedParts(before, after);
      if (inside) return inside;
      if (before === null || before === undefined) return `${field}: ${show(after)}`;
      if (after === null || after === undefined) return `${field}: ${show(before)}`;
      return `${field}: ${show(before)} → ${show(after)}`;
    }).join('; ');
  }
  if (typeof data.support === 'string') return data.support;
  if (typeof data.approval === 'string') return data.approval;
  return Object.entries(data).map(([key, value]) => `${key}: ${show(value)}`).join('; ');
}

// MenuItem -> Menu item, KitchenOrder -> Kitchen order, Support -> Support.
export function typeName(type) {
  if (!type) return '';
  const words = String(type).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
