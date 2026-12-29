// The PIN never reaches the database: only a proof worked out from it (PBKDF2, 150,000 rounds), so the data file or a backup does not show it.
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const isPin = (pin) => /^\d{4,6}$/.test(pin);

export async function proofOf(pin, salt) {
  const words = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', words.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: words.encode(salt), iterations: 150000 }, key, 256));
}
