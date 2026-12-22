import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney, parseServerDate } from '../ui/format';
import { rangeQuery, voidWhat } from './retailVoids';

const when = (value) => parseServerDate(value)?.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) ?? '';

// P6-02b (Mahesh, 15 Dec 2026): on the grocery reports, the same days by cashier (bills, discounts, returns and items
// taken off) and the list of everything taken off at the counter, with who allowed it. Shows nothing when it can't be read.
export default function RetailCounterReport({ from, to }) {
  const t = useT();
  const [cashiers, setCashiers] = useState(null);
  const [voids, setVoids] = useState(null);

  useEffect(() => {
    let live = true;
    const query = rangeQuery(from, to);
    const read = async (url) => {
      const res = await fetch(url).catch(() => null);
      return res?.ok ? res.json().catch(() => null) : null;
    };
    Promise.all([read(`/api/retail/reports/cashiers${query}`), read(`/api/retail/voids${query}`)]).then(([rows, list]) => {
      if (!live) return;
      setCashiers(Array.isArray(rows) ? rows : null);
      setVoids(Array.isArray(list) ? list : null);
    });
    return () => {
      live = false;
    };
  }, [from, to]);

  const pair = (count, amount) => (count > 0 ? t('retail.voids.countAmount', { count, amount: formatMoney(amount) }) : '0');

  return (
    <>
      {cashiers && (
        <section className="mb-4" aria-labelledby="retail-reports-cashiers">
          <h2 id="retail-reports-cashiers" className="h5">{t('retail.voids.byCashier')}</h2>
          {cashiers.length === 0 ? <p className="text-muted">{t('retail.voids.noCashiers')}</p> : (
            <div className="table-responsive">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th scope="col">{t('retail.voids.cashier')}</th>
                    <th scope="col" className="text-end">{t('retail.reports.bills')}</th>
                    <th scope="col" className="text-end">{t('retail.reports.billed')}</th>
                    <th scope="col" className="text-end">{t('retail.voids.discounts')}</th>
                    <th scope="col" className="text-end">{t('retail.voids.returns')}</th>
                    <th scope="col" className="text-end">{t('retail.voids.takenOff')}</th>
                  </tr>
                </thead>
                <tbody>
                  {cashiers.map((row) => (
                    <tr key={row.userId ?? 'unknown'} data-testid={`retail-cashier-${row.userId ?? 'unknown'}`}>
                      <td>{row.userId ? row.name : t('retail.voids.unknown')}</td>
                      <td className="text-end">{row.bills}</td>
                      <td className="text-end">{formatMoney(row.sales)}</td>
                      <td className="text-end">{pair(row.discounts, row.discountAmount)}</td>
                      <td className="text-end">{pair(row.returns, row.returnAmount)}</td>
                      <td className={`text-end ${row.voids > 0 ? 'fw-semibold' : ''}`}>{pair(row.voids, row.voidAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {voids && (
        <section className="mb-4" aria-labelledby="retail-reports-voids">
          <h2 id="retail-reports-voids" className="h5">{t('retail.voids.listTitle')}</h2>
          {voids.length === 0 ? <p className="text-muted" data-testid="retail-voids-none">{t('retail.voids.noRows')}</p> : (
            <div className="table-responsive">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th scope="col">{t('retail.voids.time')}</th>
                    <th scope="col">{t('retail.voids.cashier')}</th>
                    <th scope="col">{t('retail.voids.what')}</th>
                    <th scope="col" className="text-end">{t('retail.reports.amount')}</th>
                    <th scope="col">{t('retail.voids.allowedCol')}</th>
                    <th scope="col">{t('retail.voids.reasonCol')}</th>
                  </tr>
                </thead>
                <tbody>
                  {voids.map((row) => {
                    const [key, values] = voidWhat(row);
                    return (
                      <tr key={row.id} data-testid={`retail-void-${row.id}`}>
                        <td className="text-nowrap">{when(row.createdAt)}</td>
                        <td>{row.userName}</td>
                        <td>{t(key, values)}</td>
                        <td className="text-end">{formatMoney(row.amount)}</td>
                        <td>{row.approvedBy ?? t('retail.voids.noPin')}</td>
                        <td>{row.reason ?? ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
