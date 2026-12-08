// Crop and resize an uploaded dish photo to a centered 600x600 JPEG (quality 0.8) on client canvas.
// When canvas 2D context is unavailable (e.g. unit tests without canvas), return the original file directly.
export async function resizePhotoToJpeg(file) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return file;

  let source;
  let cleanup;
  if (typeof createImageBitmap === 'function') {
    source = await createImageBitmap(file);
    cleanup = () => source.close?.();
  } else {
    const objectUrl = URL.createObjectURL(file);
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = objectUrl;
    });
    cleanup = () => URL.revokeObjectURL(objectUrl);
  }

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
    canvas.width = 600;
    canvas.height = 600;
    ctx.drawImage(source, sx, sy, size, size, 0, 0, 600, 600);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } finally {
    cleanup?.();
  }
}
// IMG1g: the same checks for the file picker, paste (Ctrl+V) and drag and drop. Only real picture files are taken:
// no SVG (it can carry scripts and outside links), no PDF/HTML/text, and never a web address (nothing is fetched from a link).
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const MAX_PHOTO_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTO_SIDE = 8000;
export const MIN_PHOTO_SIDE = 50;

// Returns null when the file may be used, else the message key: 'onlyImages' | 'tooBig'.
export function checkPhotoFile(file) {
  if (!file || !PHOTO_TYPES.includes(file.type)) return 'onlyImages';
  if (file.size > MAX_PHOTO_FILE_BYTES) return 'tooBig';
  return null;
}

// Returns null when the decoded picture size is fine, else 'badSize' (stops decompression bombs and tiny icons).
export function checkPhotoSize(width, height) {
  if (!(width > 0) || !(height > 0)) return 'badSize';
  if (width > MAX_PHOTO_SIDE || height > MAX_PHOTO_SIDE || width < MIN_PHOTO_SIDE || height < MIN_PHOTO_SIDE) return 'badSize';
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
