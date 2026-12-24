import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useCapabilities } from '../CapabilityContext';
import DuePanel from './DuePanel';
import Icon from '../ui/Icon';

// DUE1b: the Due button in the bill window, shown when pay later is in the plan and turned on for this outlet.
export default function DueSection({ bill, due, isApprover, onDone }) {
  const t = useT();
  const { has } = useCapabilities();
  const allowed = has('due');
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!allowed) return undefined;
    let alive = true;
    fetch('/api/dues/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (alive) setEnabled(Boolean(data?.dueEnabled)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [allowed]);

  if (!allowed) return null;
  if (bill.dueCustomerId) {
    if (bill.status !== 'Unpaid' || !(due > 0)) return null; // DUE2: paid now, so it is not on due any more
    return <div className="badge text-bg-warning align-self-start" data-testid="bill-on-due">{t('due.onDue')}</div>;
  }
  if (!enabled || bill.status !== 'Unpaid' || !(due > 0)) return null;
  if (!open) {
    return (
      <button type="button" className="btn btn-outline-warning align-self-start" data-testid="bill-due" onClick={() => setOpen(true)}>
        <Icon name="book-open" className="me-1" />{t('due.button')}
      </button>
    );
  }
  return <DuePanel bill={bill} due={due} isApprover={isApprover} onCancel={() => setOpen(false)}
    onDone={(data) => { setOpen(false); onDone(data); }} />;
}
