import React, { useLayoutEffect, useRef } from 'react';

// PHONE1 (24 Dec 2026): a table that turns into cards on a phone, so its buttons are never off the screen. The words of the
// header row become the label of each value (data-label, see theme.css); on a tablet or PC it stays a normal table.
// Put the normal <table> inside. The first cell is the title of the card, a last cell with buttons its bottom row.
function labelCells(table) {
  if (!table) return;
  table.classList.add('pos-cards-table');
  const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
  for (const row of table.querySelectorAll('tbody > tr')) {
    const cells = [...row.children];
    // A row that is one message over the whole width stays as it is.
    if (cells.length !== heads.length) continue;
    cells.forEach((cell, at) => {
      const buttons = at === cells.length - 1 && !heads[at];
      if (at === 0) cell.dataset.card = 'title';
      else if (buttons) cell.dataset.card = 'buttons';
      if (heads[at]) cell.dataset.label = heads[at];
    });
  }
}

export default function CardTable({ className = '', children, ...rest }) {
  const box = useRef(null);
  // After every draw: rows come, go and change language.
  useLayoutEffect(() => { box.current?.querySelectorAll('table').forEach(labelCells); });
  return <div {...rest} ref={box} className={`pos-card table-responsive pos-cards-wrap ${className}`.trim()}>{children}</div>;
}
