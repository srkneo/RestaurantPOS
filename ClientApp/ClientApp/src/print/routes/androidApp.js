import printCss from '../print.css?raw';

export const ANDROID_APP_RELEASES_URL = 'https://github.com/farminos/open-escpos-print-service/releases';

export function isAndroidAvailable() {
  return (
    typeof navigator !== 'undefined'
    && /Android/i.test(navigator.userAgent || '')
    && typeof window !== 'undefined'
    && typeof window.CompressionStream === 'function'
  );
}

export function bytesToBase64(bytes) {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

export async function inlineImages(rootElement) {
  if (!rootElement?.querySelectorAll) return;
  const imgs = Array.from(rootElement.querySelectorAll('img'));
  await Promise.all(imgs.map(async (img) => {
    const rawSrc = img.getAttribute('src');
    if (!rawSrc || rawSrc.startsWith('data:')) return;
    try {
      const res = await fetch(rawSrc);
      if (!res.ok) return;
      const fallbackMime = rawSrc.includes('.svg') ? 'image/svg+xml' : 'image/png';
      const contentType = res.headers?.get?.('content-type') || fallbackMime;
      const mime = contentType.split(';')[0].trim() || fallbackMime;
      const buf = await res.arrayBuffer();
      const b64 = bytesToBase64(new Uint8Array(buf));
      img.setAttribute('src', `data:${mime};base64,${b64}`);
    } catch {
      // Leave image URL intact when fetch/conversion is unavailable
    }
  }));
}

export function buildHtmlDocument(element, cssText = printCss) {
  const thermalCss = '@page{margin:0mm 0mm 0mm 0mm;}@media all{body{width:100%;margin:0;background:#fff;}}';
  return `<!doctype html><html><head><meta charset="utf-8"><style>${cssText}\n${thermalCss}</style></head><body>${element.outerHTML}</body></html>`;
}

export async function buildIntentUrl(pages) {
  const json = JSON.stringify(pages);
  const input = new TextEncoder().encode(json);
  const cs = new window.CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(input);
  writer.close();

  const reader = cs.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const gzBytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    gzBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const b64 = bytesToBase64(gzBytes);
  return `intent://#Intent;scheme=print-intent;S.content=${encodeURIComponent(b64)};end`;
}

export async function sendAndroidPrint(pages, ctx = {}) {
  const intentUrl = await buildIntentUrl(pages);
  window.location.assign(intentUrl);

  setTimeout(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible' && ctx.showToast) {
      const msg = ctx.t?.('printer.androidMissing');
      const useWindow = ctx.t?.('printer.useWindow');
      ctx.showToast(
        !msg || msg === 'printer.androidMissing'
          ? 'Printer app not found. Install Open ESC/POS Print Service, or use the print window.'
          : msg,
        'error',
        ctx.url
          ? {
            label: !useWindow || useWindow === 'printer.useWindow' ? 'Use print window' : useWindow,
            onClick: () => window.open(ctx.url, '_blank', 'noopener'),
          }
          : undefined,
      );
    }
  }, 1500);

  return intentUrl;
}

export const androidAppRoute = {
  labelKey: 'printer.route.androidApp',
  label: 'Android printer app (Open ESC/POS Print Service)',
  wants: 'html',
  available: isAndroidAvailable,
  send: sendAndroidPrint,
};
