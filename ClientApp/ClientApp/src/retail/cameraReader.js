// SCAN2 (24 Dec 2026): reads barcodes from the picture of the camera. Chrome on Android has a fast reader of its own; other
// browsers load a free one (zxingReader.js).
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];
const WIDTH = 960;

// Browsers give the camera only to https pages (and to localhost).
export const canUseCamera = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
export const isTouch = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

export function openCamera() {
  return navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
}

// Which message a failed start gets.
export function cameraProblem(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'retail.camera.blocked';
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'retail.camera.none';
  return 'retail.camera.failed';
}

async function ownReader() {
  if (typeof window.BarcodeDetector !== 'function') return null;
  const have = await window.BarcodeDetector.getSupportedFormats().catch(() => []);
  if (!have.includes('ean_13')) return null;
  const detector = new window.BarcodeDetector({ formats: FORMATS.filter((f) => have.includes(f)) });
  return async (video) => (await detector.detect(video).catch(() => []))[0]?.rawValue ?? null;
}

// Gives a function that looks at the video once and answers the code, or null.
export async function makeReader() {
  const own = await ownReader();
  if (own) return own;
  const { zxingReader } = await import('./zxingReader');
  const read = zxingReader();
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!video.videoWidth) return null;
    // Only the middle of the picture, where the line is: quicker, and never the pack next to it.
    const height = Math.round(video.videoHeight / 2);
    canvas.width = Math.min(WIDTH, video.videoWidth);
    canvas.height = Math.round((height * canvas.width) / video.videoWidth);
    pen.drawImage(video, 0, Math.round(video.videoHeight / 4), video.videoWidth, height, 0, 0, canvas.width, canvas.height);
    return read(canvas);
  };
}

export const AWAY = 1200; // ms out of the picture before the same code counts again

// Decides which readings are a scan: the same code twice in a row, and once for as long as the pack stays in the picture.
export function scanGate() {
  let last = null;
  let taken = null;
  let seenAt = 0;
  return (code, now) => {
    if (!code) {
      last = null;
      return false;
    }
    const twice = last === code;
    last = code;
    if (taken === code && now - seenAt < AWAY) {
      seenAt = now;
      return false;
    }
    if (!twice) return false;
    taken = code;
    seenAt = now;
    return true;
  };
}
