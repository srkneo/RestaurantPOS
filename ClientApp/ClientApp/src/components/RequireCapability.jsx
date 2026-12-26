import React from 'react';
import { useCapabilities } from '../CapabilityContext';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import SupportLine from '../about/SupportLine';

// C8: a page of a capability the business does not have shows "not in your plan" instead of the page
// (typed address, old bookmark). Without a capability the page is always shown.
// FIX01 (Mahesh, 15 Dec 2026): a capability can have its own message. A shop without grocery billing that opens a
// /retail page reads "Grocery billing is not switched on for this shop." (grocery test plan GCTR-32, GSTK-23, GPUR-25).
const OFF_MESSAGES = { retail: 'capability.offRetail' };

export default function RequireCapability({ capability, children }) {
  const { has, loading } = useCapabilities();
  const t = useT();
  if (!capability) return children;
  if (loading) return <StateMessage kind="loading" />;
  if (!has(capability)) {
    return (
      <div className="container py-4">
        <StateMessage kind="error" message={t(OFF_MESSAGES[capability] ?? 'capability.off')} />
        <SupportLine />
      </div>
    );
  }
  return children;
}
