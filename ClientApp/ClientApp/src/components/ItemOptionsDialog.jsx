import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import FormDialog from '../ui/FormDialog';
import { formatMoney } from '../ui/format';
import { choicePrice, firstMissing, ruleText } from './addOnRules';
import { isTyping } from './posKeys';

const pickedIn = (group, picks) => group.choices.filter((c) => (picks[group.id] ?? []).includes(c.id));

// POS and QR menu: opens when an item with sizes, extras or (ADD1b) add-on groups is tapped. The price shown here is only
// a preview; the server prices the order from the menu and checks the group rules again.
export default function ItemOptionsDialog({ item, onCancel, onAdd }) {
  const t = useT();
  const variants = item?.variants ?? [];
  const addOns = item?.addOns ?? [];
  const groups = item?.groups ?? [];
  const [variantId, setVariantId] = useState(null);
  const [chosen, setChosen] = useState([]);
  // ADD1b: the choices picked in each add-on group, as { [groupId]: [choiceId, ...] }.
  const [picks, setPicks] = useState({});

  useEffect(() => {
    setVariantId((item?.variants ?? []).find((v) => v.isAvailable)?.id ?? null);
    setChosen([]);
    setPicks({});
  }, [item]);

  // KEY1b (Mahesh, 11 Dec): number keys 1-9 pick size 1-9 (a sold-out size is skipped); Space ticks the add-on in focus
  // and Enter adds (FormDialog), the group rules still apply.
  useEffect(() => {
    if (!item) return undefined;
    const onKey = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target) || !/^[1-9]$/.test(e.key ?? '')) return;
      const size = (item.variants ?? [])[Number(e.key) - 1];
      if (!size?.isAvailable) return;
      e.preventDefault();
      setVariantId(size.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item]);

  if (!item) return null;

  const variant = variants.find((v) => v.id === variantId) ?? null;
  const sizeName = variant?.name ?? null;
  const extras = addOns.filter((a) => chosen.includes(a.id));
  const choices = groups.flatMap((g) => pickedIn(g, picks));
  const price = (variant ? Number(variant.price) : Number(item.price))
    + extras.reduce((sum, a) => sum + Number(a.price), 0)
    + choices.reduce((sum, c) => sum + choicePrice(c, sizeName), 0);
  const noSize = variants.length > 0 && !variant;
  const missing = firstMissing(groups, picks);

  const toggle = (id) => setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  // Choose 1 groups swap the choice; other groups tick and untick, and take no more than Max.
  const pick = (group, choiceId) => setPicks((prev) => {
    const now = prev[group.id] ?? [];
    if (now.includes(choiceId)) return { ...prev, [group.id]: now.filter((x) => x !== choiceId) };
    if (group.maxChoices === 1) return { ...prev, [group.id]: [choiceId] };
    if (now.length >= group.maxChoices) return prev;
    return { ...prev, [group.id]: [...now, choiceId] };
  });

  const submit = () => {
    if (noSize || missing) return;
    const groupText = groups.map((g) => {
      const names = pickedIn(g, picks).map((c) => c.name);
      return names.length > 0 ? `${g.name}: ${names.join(' & ')}` : null;
    }).filter(Boolean);
    const parts = [...groupText, ...extras.map((a) => a.name)];
    onAdd({
      id: item.id,
      name: variant ? `${item.name} (${variant.name})` : item.name,
      price,
      variantId: variant?.id ?? null,
      addOnIds: extras.map((a) => a.id),
      choiceIds: choices.map((c) => c.id),
      options: parts.length > 0 ? parts.join(', ') : null,
    });
  };

  return (
    <FormDialog open title={item.name} submitLabel={t('options.add', { price: formatMoney(price) })} onCancel={onCancel} onSubmit={submit}
      error={noSize ? t('options.allSoldOut') : null} submitDisabled={missing !== null}>
      {variants.length > 0 && (
        <div role="group" aria-label={t('options.chooseSize')}>
          <div className="fw-semibold mb-2">{t('options.chooseSize')}</div>
          <div className="pos-chips">
            {variants.map((v) => (
              <button key={v.id} type="button" className="pos-chip" aria-pressed={v.id === variantId} disabled={!v.isAvailable}
                onClick={() => setVariantId(v.id)}>
                {v.name} · {formatMoney(v.price)}{v.isAvailable ? '' : ` (${t('options.soldOut')})`}
              </button>
            ))}
          </div>
        </div>
      )}
      {groups.map((g) => {
        const now = picks[g.id] ?? [];
        const full = g.maxChoices > 1 && now.length >= g.maxChoices;
        return (
          <div key={`group-${g.id}`} role="group" aria-label={g.name}>
            <div className="fw-semibold mb-2">{g.name} <span className="small text-body-secondary fw-normal">· {ruleText(t, g)}</span></div>
            <div className="pos-chips">
              {g.choices.map((c) => {
                const on = now.includes(c.id);
                const cost = choicePrice(c, sizeName);
                return (
                  <button key={c.id} type="button" className="pos-chip" aria-pressed={on} disabled={!c.isAvailable || (full && !on)}
                    onClick={() => pick(g, c.id)}>
                    {c.name}{cost > 0 ? ` + ${formatMoney(cost)}` : ''}{c.isAvailable ? '' : ` (${t('options.soldOut')})`}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {addOns.length > 0 && (
        <div role="group" aria-label={t('options.chooseExtras')}>
          <div className="fw-semibold mb-2">{t('options.chooseExtras')}</div>
          <div className="pos-chips">
            {addOns.map((a) => (
              <button key={a.id} type="button" className="pos-chip" aria-pressed={chosen.includes(a.id)} disabled={!a.isAvailable}
                onClick={() => toggle(a.id)}>
                {a.name} + {formatMoney(a.price)}{a.isAvailable ? '' : ` (${t('options.soldOut')})`}
              </button>
            ))}
          </div>
        </div>
      )}
      {missing && <p className="pos-hint mb-0">{t('addon.pickFirst', { name: missing.name, rule: ruleText(t, missing) })}</p>}
    </FormDialog>
  );
}
