import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import Icon from '../ui/Icon';
import { dayKey, openToday, useAdvanceOn } from './advanceOrders';

// ADV1b (Mahesh, 13 Dec 2026): POS top bar: how many advance orders are due today; a tap opens the Advance tab.
export default function AdvanceTodayChip() {
  const t = useT();
  const on = useAdvanceOn();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    const load = () => {
      const today = dayKey(new Date());
      Promise.resolve()
        .then(() => fetch(`/api/advance-orders?from=${today}&to=${today}`))
        .then((res) => (res?.ok ? res.json() : null))
        .then((list) => { if (alive && Array.isArray(list)) setCount(openToday(list)); })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 5 * 60000);
    window.addEventListener('advance-orders-changed', load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('advance-orders-changed', load);
    };
  }, [on]);

  if (!on || count === 0) return null;
  return (
    <Link to="/orders?view=advance" className="pos-chip pos-advance-today" data-testid="pos-advance-today">
      <Icon name="calendar-days" className="me-1" />{t('advance.today', { count })}
    </Link>
  );
}
