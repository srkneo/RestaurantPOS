import React, { useEffect, useRef, useState } from 'react';

// IMG1gb: the picked/pasted/dropped photo waits until Save in Add item. Its preview is DRAWN on a canvas from the
// re-encoded picture, never put into an <img src>, so no data from the clipboard or a drop reaches the page as markup.
export default function PendingPhotoPreview({ file, label }) {
  const ref = useRef(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d');
    if (!file || !ctx || typeof createImageBitmap !== 'function') {
      setDrawn(false);
      return undefined;
    }
    createImageBitmap(file)
      .then((bitmap) => {
        if (cancelled) { bitmap.close?.(); return; }
        canvas.width = 144;
        canvas.height = 144;
        ctx.drawImage(bitmap, 0, 0, 144, 144);
        bitmap.close?.();
        setDrawn(true);
      })
      .catch(() => { if (!cancelled) setDrawn(false); });
    return () => { cancelled = true; };
  }, [file]);

  return (
    <>
      <canvas ref={ref} className="pos-photo-canvas" width="144" height="144" role="img" aria-label={label} hidden={!drawn} />
      {!drawn && <span className="pos-hint mb-0">{label}</span>}
    </>
  );
}
