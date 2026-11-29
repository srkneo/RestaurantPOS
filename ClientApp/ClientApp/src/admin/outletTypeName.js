// OT1: an outlet type's name in the chosen language. A type without a text (custom, or a type the
// screens do not know yet) shows the name the server sent.
export function outletTypeName(t, key, fallback) {
  const textKey = `outletTypes.${key}`;
  const text = t(textKey);
  return text === textKey ? fallback : text;
}
