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
