// The support details and the version, loaded once and shared by the footer and the About page.
let pending = null;

export function loadAbout(force = false) {
  if (force || !pending) {
    const request = fetch('/api/about')
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => {
        // A failed load is not kept, so the next screen tries again.
        if (!data && pending === request) pending = null;
        return data;
      });
    pending = request;
  }
  return pending;
}

// For tests.
export function clearAbout() {
  pending = null;
}

// "v1.7.2" for a release, the plain text for anything else (e.g. "dev").
export const versionText = (version) => (/^\d/.test(version || '') ? `v${version}` : version || '');

// tel: links need digits and an optional leading +.
export const telLink = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;

// APP1b2: the Android app on this server ({ version, url } from GET /api/app/android), or null when there is none.
// Only a release number and a download under /app/ on this same site are accepted.
export async function loadAndroidApp() {
  try {
    const res = await fetch('/api/app/android');
    if (!res.ok) return null;
    const data = await res.json();
    const version = String(data?.version || '');
    const url = String(data?.url || '');
    if (!/^\d+\.\d+\.\d+$/.test(version) || !/^\/app\/[a-z0-9.-]+\.apk$/.test(url) || url.includes('..')) return null;
    return { version, url };
  } catch {
    return null;
  }
}

// WIN1c: the Windows installers on this server ({ version, installers: [{ edition, shop, url, size }] } from
// GET /api/app/windows), or null when there are none. The same rules: a release number and a download on this same site.
export async function loadWindowsApp() {
  try {
    const res = await fetch('/api/app/windows');
    if (!res.ok) return null;
    const data = await res.json();
    const version = String(data?.version || '');
    const installers = (Array.isArray(data?.installers) ? data.installers : [])
      .filter((i) => ['restaurant', 'grocery'].includes(i?.edition) && /^\/app\/windows\/AllInOnePOS-[A-Za-z0-9.-]+\.exe$/.test(i.url))
      .map((i) => ({ edition: i.edition, shop: i.shop === true, url: i.url, size: Number(i.size) || 0 }));
    return /^\d+\.\d+\.\d+$/.test(version) && installers.length > 0 ? { version, installers } : null;
  } catch {
    return null;
  }
}

// wa.me needs the country code and digits only; a 10-digit Indian number gets 91 in front.
export function whatsAppLink(number) {
  const digits = String(number || '').replace(/\D/g, '');
  if (digits.length === 0) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}
