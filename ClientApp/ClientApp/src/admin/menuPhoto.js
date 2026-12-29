async function open(file) {
  if (typeof createImageBitmap === 'function') {
    const source = await createImageBitmap(file);
    return { source, cleanup: () => source.close?.() };
  }
  const objectUrl = URL.createObjectURL(file);
  const source = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = objectUrl;
  });
  return { source, cleanup: () => URL.revokeObjectURL(objectUrl) };
}

// OFFA7d: a logo from the camera or gallery of a phone is often some MB; the shop's logo may have 512 KB. A big one is made to fit in 600x600,
// as PNG when that is small enough (a see-through background stays), else as JPEG on white. A small one stays as it is.
export const LOGO_AS_IT_IS = 200 * 1024;
export async function fitLogo(file) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext?.('2d');
  if (!ctx || file.size <= LOGO_AS_IT_IS || checkPhotoFile(file)) return file;
  const { source, cleanup } = await open(file);
  try {
    const [width, height] = [source.width || source.naturalWidth, source.height || source.naturalHeight];
    if (checkPhotoSize(width, height)) return file;
    const scale = Math.min(1, 600 / Math.max(width, height));
    [canvas.width, canvas.height] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    const made = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const png = await made('image/png');
    if (png && png.size <= LOGO_AS_IT_IS) return new File([png], 'logo.png', { type: 'image/png' });
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const jpeg = await made('image/jpeg');
    return jpeg ? new File([jpeg], 'logo.jpg', { type: 'image/jpeg' }) : file;
  } finally {
    cleanup();
  }
}

// Crop and resize an uploaded dish photo to a centered square JPEG (600x600, quality 0.8) on client canvas.
// When canvas 2D context is unavailable (e.g. unit tests without canvas), return the original file directly.
export async function resizePhotoToJpeg(file, { side = 600, quality = 0.8 } = {}) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return file;

  const { source, cleanup } = await open(file);
  try {
    const width = source.width || source.naturalWidth;
    const height = source.height || source.naturalHeight;
    if (checkPhotoSize(width, height)) {
      const err = new Error('badSize');
      err.code = 'badSize';
      throw err;
    }
    const size = Math.min(width, height);
    const sx = Math.max(0, (width - size) / 2);
    const sy = Math.max(0, (height - size) / 2);
    canvas.width = side;
    canvas.height = side;
    ctx.drawImage(source, sx, sy, size, size, 0, 0, side, side);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } finally {
    cleanup();
  }
}
// IMG1g: the same checks for the file picker, paste (Ctrl+V) and drag and drop. Only real picture files are taken:
// no SVG (it can carry scripts and outside links), no PDF/HTML/text, and never a web address (nothing is fetched from a link).
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const MAX_PHOTO_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTO_SIDE = 8000;

// Returns null when the file may be used, else the message key: 'onlyImages' | 'tooBig'.
export function checkPhotoFile(file) {
  if (!file || !PHOTO_TYPES.includes(file.type)) return 'onlyImages';
  if (file.size > MAX_PHOTO_FILE_BYTES) return 'tooBig';
  return null;
}

// Returns null when the decoded picture size is fine, else 'badSize' (stops decompression bombs; any small picture is fine).
export function checkPhotoSize(width, height) {
  if (!(width > 0) || !(height > 0)) return 'badSize';
  if (width > MAX_PHOTO_SIDE || height > MAX_PHOTO_SIDE) return 'badSize';
  return null;
}

// From a paste (clipboardData) or a drop (dataTransfer): { file } for the first allowed picture,
// { error: 'onlyImages' } when only other files came, { error: 'noLinks' } when only a web address or HTML came,
// { error: null } when it is plain text (leave it alone).
export function pickPhotoFromTransfer(transfer) {
  if (!transfer) return { error: null };
  const files = [];
  for (const f of Array.from(transfer.files ?? [])) files.push(f);
  if (files.length === 0) {
    for (const item of Array.from(transfer.items ?? [])) {
      if (item.kind === 'file') {
        const f = item.getAsFile?.();
        if (f) files.push(f);
      }
    }
  }
  const picture = files.find((f) => PHOTO_TYPES.includes(f.type));
  if (picture) return { file: picture };
  if (files.length > 0) return { error: 'onlyImages' };
  const types = Array.from(transfer.types ?? []);
  if (types.includes('text/uri-list') || types.includes('text/html')) return { error: 'noLinks' };
  return { error: null };
}
