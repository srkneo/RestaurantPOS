import React from 'react';
import { useCapabilities } from '../CapabilityContext';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';

// C8: a page of a capability the business does not have shows "not in your plan" instead of the page
// (typed address, old bookmark). Without a capability the page is always shown.
export default function RequireCapability({ capability, children }) {
  const { has, loading } = useCapabilities();
  const t = useT();
  if (!capability) return children;
  if (loading) return <StateMessage kind="loading" />;
  if (!has(capability)) {
    return (
      <div className="container py-4">
        <StateMessage kind="error" message={t('capability.off')} />
      </div>
    );
  }
  return children;
}
