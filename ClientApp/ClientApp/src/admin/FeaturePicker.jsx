import React from 'react';
import { useT } from '../i18n/I18nContext';
import { billingChoices, billingOf, changeBilling, nextCapabilities, shownFeatures } from './featureRules';

// FEAT1: round buttons for what goes one at a time (how the shop bills), boxes for the features that go with it.
export default function FeaturePicker({ idPrefix, type, features, value, onChange }) {
  const t = useT();
  const billing = billingOf(features, value);
  const choices = billingChoices(type);
  const shown = shownFeatures(features, billing);

  return (
    <>
      <fieldset className="mt-3 mb-3">
        <legend className="form-label fs-6 mb-1">{t('platform.billing')}</legend>
        {billing === 'mixed' && <p className="pos-hint mt-0" data-testid="feature-mixed">{t('platform.billing.mixed')}</p>}
        {choices.map((c) => (
          <div className="form-check" key={c}>
            <input className="form-check-input" type="radio" name={`${idPrefix}-billing`} id={`${idPrefix}-billing-${c}`}
              checked={billing === c} onChange={() => onChange(changeBilling(features, value, c))} />
            <label className="form-check-label" htmlFor={`${idPrefix}-billing-${c}`}>
              {t(`platform.billing.${c}`)} <span className="text-muted">{t(`platform.billing.${c}Hint`)}</span>
            </label>
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend className="form-label fs-6 mb-1">{t('platform.featuresMore')}</legend>
        <div className="pos-feature-grid">
          {shown.map((c) => (
            <div className={`form-check${c.under ? ' pos-feature-under' : ''}`} key={c.key}>
              <input className="form-check-input" type="checkbox" id={`${idPrefix}-${c.key}`}
                checked={value.includes(c.key)} onChange={(e) => onChange(nextCapabilities(features, value, c.key, e.target.checked))} />
              <label className="form-check-label" htmlFor={`${idPrefix}-${c.key}`} title={c.description}>{c.name}</label>
            </div>
          ))}
        </div>
        {billing === 'grocery' && <p className="pos-hint mb-0" data-testid="feature-grocery-has">{t('platform.billing.groceryHas')}</p>}
      </fieldset>
    </>
  );
}
