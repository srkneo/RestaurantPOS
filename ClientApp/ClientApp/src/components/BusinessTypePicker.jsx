import React from 'react';
import { useT } from '../i18n/I18nContext';
import { outletTypeName } from '../admin/outletTypeName';

const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const GROUPS = [
  { tier: 'full', title: 'pricing.fullTitle' },
  { tier: 'shop', title: 'pricing.shopTitle' },
];

// SIGN2b (Mahesh, 19 Dec 2026): what kind of business it is, as buttons in two price groups. Used on the signup page and
// for the owner's change on the Subscription page. types comes from GET /api/signup/plans.
export default function BusinessTypePicker({ types, value, onPick, labelledBy }) {
  const t = useT();
  if (!Array.isArray(types) || types.length === 0) return null;
  return (
    <div className="d-flex flex-column gap-2" role="group" aria-labelledby={labelledBy}>
      {GROUPS.map(({ tier, title }) => {
        const list = types.filter((x) => x.tier === tier);
        if (list.length === 0) return null;
        return (
          <div key={tier}>
            <div className="small text-body-secondary mb-1">{t(title)} · {t('pricing.perMonth', { price: rupees(list[0].monthly) })}</div>
            <div className="row g-2">
              {list.map((x) => (
                <div className="col-6" key={x.key}>
                  <button type="button" aria-pressed={value === x.key} onClick={() => onPick(x.key)}
                    className={`btn w-100 h-100 px-2 text-wrap lh-sm ${value === x.key ? 'btn-primary' : 'btn-outline-secondary'}`}>
                    {outletTypeName(t, x.key, x.name)}
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
