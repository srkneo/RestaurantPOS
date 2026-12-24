import React, { useRef } from 'react';
import { TILL_LIMITS, clampSize } from './tillLayout';

// GROCUI7 (24 Dec 2026): the line between two parts of the till. Drag it with the mouse or a finger, or move it with the arrow
// keys; a double click puts the usual size back. kind 'side': the width of the right column; 'last': the height of the paid bill.
export default function RetailSplitter({ kind, label, size, onSize, measure }) {
  const dragging = useRef(false);
  const upright = kind === 'side';
  const at = (e) => {
    const area = measure();
    if (!area) return;
    onSize(clampSize(kind, upright ? area.right - e.clientX : area.bottom - e.clientY, area));
  };
  const onKeyDown = (e) => {
    const step = { [upright ? 'ArrowLeft' : 'ArrowUp']: 24, [upright ? 'ArrowRight' : 'ArrowDown']: -24 }[e.key];
    if (!step) return;
    // The arrows also work on the bill, so this press stays here.
    e.preventDefault();
    e.stopPropagation();
    const area = measure();
    if (area) onSize(clampSize(kind, (size ?? (upright ? area.width : area.height)) + step, area));
  };
  return (
    <div
      role="separator" tabIndex={0} aria-label={label} title={label} aria-orientation={upright ? 'vertical' : 'horizontal'}
      aria-valuemin={TILL_LIMITS[kind].min} aria-valuemax={TILL_LIMITS[kind].max} aria-valuenow={Math.round(size ?? TILL_LIMITS[kind].usual)}
      className={`retail-splitter retail-splitter-${kind}`} data-testid={`retail-splitter-${kind}`}
      onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); e.preventDefault(); }}
      onPointerMove={(e) => { if (dragging.current) at(e); }}
      onPointerUp={() => { dragging.current = false; }}
      onPointerCancel={() => { dragging.current = false; }}
      onDoubleClick={() => onSize(null)}
      onKeyDown={onKeyDown}
    />
  );
}
