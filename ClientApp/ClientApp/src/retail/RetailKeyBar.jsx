import React from 'react';

// GROCUI2 (22 Dec 2026): the bar of counter keys along the bottom of the grocery till. Every key is also a button, so the
// same work is done by touch or mouse. An item with till: true is for the wide till only and is left out on a phone.
export default function RetailKeyBar({ label, items }) {
  return (
    <div className="retail-keybar" role="toolbar" aria-label={label}>
      {items.map((item) => (
        <button key={item.key} type="button" className={`btn btn-outline-secondary${item.till ? ' retail-keybar-till' : ''}`}
          aria-keyshortcuts={item.key} disabled={item.disabled} onClick={item.onClick}>
          <kbd className="retail-key" aria-hidden="true">{item.show ?? item.key}</kbd>{item.label}
        </button>
      ))}
    </div>
  );
}
