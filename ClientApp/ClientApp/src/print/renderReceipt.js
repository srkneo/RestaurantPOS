import { toCanvas } from 'html-to-image';
import { PRINT_DELAY_MS } from './PrintPages';

export function waitForImages(element, timeoutMs = PRINT_DELAY_MS) {
  const imgs = Array.from(element.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    Promise.all(imgs.map((img) => (
      img.complete
        ? Promise.resolve()
        : new Promise((r) => {
          img.addEventListener('load', r, { once: true });
          img.addEventListener('error', r, { once: true });
        })
    ))).then(() => {
      clearTimeout(timer);
      done();
    });
  });
}

export async function renderToCanvas(element, widthDots) {
  await waitForImages(element);
  const measured = element.offsetWidth || widthDots;
  return toCanvas(element, {
    backgroundColor: '#ffffff',
    pixelRatio: widthDots / measured,
  });
}
