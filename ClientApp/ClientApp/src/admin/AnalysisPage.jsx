import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { formatMoney } from '../ui/format';
import './AnalysisPage.css';

const PALETTE = ['#15803d', '#0284c7', '#d97706', '#7c3aed', '#e11d48', '#0d9488', '#64748b'];

const money = formatMoney;

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const fromIso = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

function quickRange(kind, base) {
  const today = base ? fromIso(base) : new Date();
  if (kind === 'thisWeek') {
    const start = new Date(today);
    const offset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - offset);
    return { from: iso(start), to: iso(today) };
  }
  if (kind === 'thisMonth') {
    return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) };
  }
  if (kind === 'lastMonth') {
    return {
      from: iso(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      to: iso(new Date(today.getFullYear(), today.getMonth(), 0)),
    };
  }
  if (kind === 'thisYear') {
    return { from: iso(new Date(today.getFullYear(), 0, 1)), to: iso(today) };
  }
  if (kind === 'last12Months') {
    const start = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1);
    return { from: iso(start), to: iso(today) };
  }
  return { from: iso(today), to: iso(today) };
}

function spanDays(from, to) {
  if (!from || !to) return 1;
  const a = fromIso(from);
  const b = fromIso(to);
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

function allowedGroupings(days) {
  if (days <= 1) return ['day'];
  if (days <= 62) return ['day', 'week', 'month'];
  if (days <= 182) return ['week', 'month'];
  if (days <= 366) return ['week', 'month', 'year'];
  return ['month', 'year'];
}

function Delta({ value }) {
  if (value === null || value === undefined) return <div className="pos-hint">—</div>;
  const n = Number(value);
  const cls = n > 0 ? 'text-success' : n < 0 ? 'text-danger' : 'pos-hint';
  const sign = n > 0 ? `▲ +${n.toFixed(1)}%` : n < 0 ? `▼ ${n.toFixed(1)}%` : '0.0%';
  return <div className={`small fw-semibold ${cls}`}>{sign}</div>;
}

function ChartCard({ title, children, tableHead, tableRows, tableFoot, note }) {
  const t = useT();
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="pos-card p-3" aria-label={title}>
      <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
        <h2 className="h5 mb-0">{title}</h2>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          aria-pressed={asTable}
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? t('analysis.showChart') : t('analysis.showTable')}
        </button>
      </div>
      {asTable ? (
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <thead>
              <tr>{tableHead.map((h, i) => <th key={h} scope="col" className={i === 0 ? '' : 'text-end'}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {tableRows.map((row) => (
                <tr key={row.key}>{row.cells.map((c, idx) => <td key={idx} className={idx === 0 ? '' : 'text-end'}>{c}</td>)}</tr>
              ))}
            </tbody>
            {tableFoot && (
              <tfoot>
                <tr className="fw-semibold">
                  {tableFoot.map((c, idx) => <td key={tableHead[idx]} className={idx === 0 ? '' : 'text-end'}>{c}</td>)}
                </tr>
              </tfoot>
            )}
          </table>
          {note && <p className="pos-hint small mt-2 mb-0">{note}</p>}
        </div>
      ) : children}
    </section>
  );
}

export default function AnalysisPage() {
  const t = useT();
  const [preset, setPreset] = useState('today');
  const [customOpen, setCustomOpen] = useState(false);
  const [range, setRange] = useState(() => quickRange('today'));
  const [groupBy, setGroupBy] = useState(null);
  const [businessToday, setBusinessToday] = useState(null);
  const [state, setState] = useState({ status: 'loading' });
  const [showOther, setShowOther] = useState(false);

  const load = useCallback(async (r, g) => {
    setState({ status: 'loading' });
    try {
      const qs = new URLSearchParams();
      if (r) {
        qs.set('from', r.from);
        qs.set('to', r.to);
      }
      if (g) qs.set('groupBy', g);
      const url = qs.toString() ? `/api/reports/analysis?${qs}` : '/api/reports/analysis';
      const res = await fetch(url);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: 'error', message: data.message });
        return;
      }
      if (!r && data.from && data.to) {
        setRange({ from: data.from, to: data.to });
        setBusinessToday(data.to);
      }
      if (data.groupBy) setGroupBy(data.groupBy);
      setState({ status: 'ready', data });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load(null, null);
  }, [load]);

  const pickPreset = (kind) => {
    setPreset(kind);
    if (kind === 'custom') {
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    const nextRange = quickRange(kind, businessToday);
    setRange(nextRange);
    const allowed = allowedGroupings(spanDays(nextRange.from, nextRange.to));
    const nextGroup = allowed.includes(groupBy) ? groupBy : null;
    load(nextRange, nextGroup);
  };

  const pickGroup = (g) => {
    setGroupBy(g);
    load(range, g);
  };

  const data = state.data;
  const days = spanDays(range.from, range.to);
  const groupings = allowedGroupings(days);

  // ANA2 (Mahesh, 10 Dec 2026): the API returns every item. The chart shows the top 6 by amount plus
  // Other (N items); every slice carries amount, qty and % share, and the table and the Other list show each item.
  const allItems = useMemo(() => {
    const list = (data?.topItems ?? []).map((x) => ({ name: x.name, quantity: Number(x.quantity), amount: Number(x.amount) }));
    list.sort((a, b) => b.amount - a.amount || b.quantity - a.quantity || a.name.localeCompare(b.name));
    const total = list.reduce((s, x) => s + x.amount, 0);
    return list.map((x) => ({ ...x, share: total > 0 ? (x.amount * 100) / total : 0 }));
  }, [data]);

  const itemsTotal = useMemo(() => ({
    quantity: allItems.reduce((s, x) => s + x.quantity, 0),
    amount: allItems.reduce((s, x) => s + x.amount, 0),
  }), [allItems]);

  const otherItems = useMemo(() => allItems.slice(6), [allItems]);

  const itemSlices = useMemo(() => {
    const top6 = allItems.slice(0, 6).map((x) => ({ ...x }));
    if (otherItems.length > 0) {
      const amount = otherItems.reduce((s, x) => s + x.amount, 0);
      top6.push({
        name: t('analysis.otherItems', { count: otherItems.length }),
        quantity: otherItems.reduce((s, x) => s + x.quantity, 0),
        amount,
        share: itemsTotal.amount > 0 ? (amount * 100) / itemsTotal.amount : 0,
        isOther: true,
      });
    }
    return top6;
  }, [allItems, otherItems, itemsTotal, t]);

  const allCategories = useMemo(() => data?.allCategories ?? data?.categories ?? [], [data]);

  const categorySlices = useMemo(() => {
    const grouped = data?.categories ?? [];
    const shown = grouped.filter((c) => c.name !== 'Other').length;
    const hidden = Math.max(0, allCategories.length - shown);
    return grouped.map((c) => (c.name === 'Other' && hidden > 1
      ? { ...c, name: t('analysis.otherCategories', { count: hidden }) }
      : c));
  }, [data, allCategories, t]);

  const colorOf = useMemo(() => {
    const map = new Map();
    const names = [
      ...(itemSlices.map((x) => x.name)),
      ...(categorySlices.map((x) => x.name)),
      ...((data?.payments ?? []).map((x) => x.name)),
    ];
    let idx = 0;
    for (const name of names) {
      if (!map.has(name)) {
        map.set(name, PALETTE[idx % PALETTE.length]);
        idx++;
      }
    }
    return (name) => map.get(name) ?? PALETTE[0];
  }, [data, itemSlices, categorySlices]);

  const wkWeData = useMemo(() => {
    if (!data?.weekdayWeekend) return [];
    return [
      { label: t('analysis.weekday'), averagePerDay: Number(data.weekdayWeekend.weekday.averagePerDay), bills: data.weekdayWeekend.weekday.bills, sales: Number(data.weekdayWeekend.weekday.sales) },
      { label: t('analysis.weekend'), averagePerDay: Number(data.weekdayWeekend.weekend.averagePerDay), bills: data.weekdayWeekend.weekend.bills, sales: Number(data.weekdayWeekend.weekend.sales) },
    ];
  }, [data, t]);

  const hourData = useMemo(() => {
    if (!data?.hours) return [];
    return data.hours.map((h) => ({ label: `${String(h.hour).padStart(2, '0')}:00`, bills: h.bills, sales: Number(h.sales) }));
  }, [data]);

  const PRESETS = [
    ['thisWeek', t('analysis.range.thisWeek')],
    ['thisMonth', t('analysis.range.thisMonth')],
    ['lastMonth', t('analysis.range.lastMonth')],
    ['thisYear', t('analysis.range.thisYear')],
    ['last12Months', t('analysis.range.last12Months')],
    ['custom', t('analysis.range.custom')],
  ];

  const GROUPS = [
    ['day', t('analysis.group.day')],
    ['week', t('analysis.group.week')],
    ['month', t('analysis.group.month')],
    ['year', t('analysis.group.year')],
  ];

  const sliceValue = (s) => {
    let text = money(s.amount);
    if (s.quantity !== undefined) text += `, ${t('analysis.qtyShort', { qty: s.quantity })}`;
    if (s.share !== undefined) text += ` (${Number(s.share).toFixed(1)}%)`;
    return text;
  };

  const sliceText = (s) => `${s.name}: ${sliceValue(s)}`;

  const pieTooltip = (val, name, item) => {
    const p = item?.payload?.payload ?? item?.payload ?? {};
    return sliceValue({ amount: val, quantity: p.quantity, share: p.share });
  };

  const renderPie = (slices, onOther) => (
    <>
      <div className="ana-chart-box">
        <ResponsiveContainer width="100%" height={220} initialDimension={{ width: 420, height: 220 }}>
          <PieChart>
            <Pie
              data={slices}
              dataKey="amount"
              nameKey="name"
              innerRadius={48}
              outerRadius={80}
              isAnimationActive={false}
              onClick={(entry) => { if (onOther && (entry?.isOther || entry?.payload?.isOther)) onOther(); }}
            >
              {slices.map((s) => <Cell key={s.name} fill={colorOf(s.name)} />)}
            </Pie>
            <Tooltip formatter={pieTooltip} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="ana-legend mt-2">
        {slices.map((s) => (
          <span key={s.name}>
            <span className="ana-swatch" style={{ backgroundColor: colorOf(s.name) }} />
            {s.isOther && onOther ? (
              <button type="button" className="btn btn-link btn-sm p-0 align-baseline" aria-expanded={showOther} onClick={onOther}>
                {sliceText(s)}
              </button>
            ) : sliceText(s)}
          </span>
        ))}
      </div>
    </>
  );

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('analysis.title')}</h1>
      </div>

      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div className="d-flex flex-wrap gap-2" role="group" aria-label={t('analysis.rangeLabel')}>
          {PRESETS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`btn btn-sm ${preset === id ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => pickPreset(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="d-flex flex-wrap gap-1" role="group" aria-label={t('analysis.groupLabel')}>
          {GROUPS.filter(([id]) => groupings.includes(id)).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`btn btn-sm ${(data?.groupBy ?? groupBy) === id ? 'btn-dark' : 'btn-outline-secondary'}`}
              onClick={() => pickGroup(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {customOpen && (
        <form
          className="d-flex flex-wrap align-items-end gap-2 mb-3"
          onSubmit={(e) => { e.preventDefault(); load(range, groupBy); }}
        >
          <div>
            <label htmlFor="ana-from" className="form-label">{t('reports.from')}</label>
            <input id="ana-from" type="date" className="form-control" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </div>
          <div>
            <label htmlFor="ana-to" className="form-label">{t('reports.to')}</label>
            <input id="ana-to" type="date" className="form-control" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary px-4">{t('reports.show')}</button>
        </form>
      )}

      {state.status === 'loading' && <StateMessage kind="loading" />}
      {state.status === 'error' && (state.message
        ? <p className="text-danger" role="alert">{state.message}</p>
        : <StateMessage kind="error" onRetry={() => load(range, groupBy)} />)}

      {state.status === 'ready' && data.totals.bills === 0 && (
        <StateMessage kind="empty" message={t('analysis.empty')} />
      )}

      {state.status === 'ready' && data.totals.bills > 0 && (
        <div className="d-flex flex-column gap-3">
          <section className="ana-tiles" aria-label={t('reports.summary')}>
            <div className="pos-card p-3">
              <div className="pos-hint">{t('analysis.tile.sales')}</div>
              <div className="h4 mb-1">{money(data.totals.sales)}</div>
              <Delta value={data.changePercent.sales} />
            </div>
            <div className="pos-card p-3">
              <div className="pos-hint">{t('analysis.tile.bills')}</div>
              <div className="h4 mb-1">{data.totals.bills}</div>
              <Delta value={data.changePercent.bills} />
            </div>
            <div className="pos-card p-3">
              <div className="pos-hint">{t('analysis.tile.avgBill')}</div>
              <div className="h4 mb-1">{money(data.totals.averageBill)}</div>
              <div className="pos-hint">{t('analysis.prevPeriod')}: {money(data.previous.averageBill)}</div>
            </div>
            <div className="pos-card p-3">
              <div className="pos-hint">{t('analysis.tile.itemsSold')}</div>
              <div className="h4 mb-1">{data.totals.itemsSold}</div>
              <div className="pos-hint">{t('analysis.prevPeriod')}: {data.previous.itemsSold}</div>
            </div>
          </section>

          <div className="ana-grid">
            <ChartCard
              title={t('analysis.chart.series')}
              tableHead={[t('reports.date'), t('reports.bills'), t('reports.total')]}
              tableRows={data.series.map((s) => ({ key: s.start, cells: [s.label, s.bills, money(s.sales)] }))}
            >
              <div className="ana-chart-box">
                <ResponsiveContainer width="100%" height={240} initialDimension={{ width: 420, height: 240 }}>
                  <BarChart data={data.series}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis />
                    <Tooltip formatter={(val) => money(val)} />
                    <Bar dataKey="sales" fill={PALETTE[0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title={t('analysis.chart.topItemsPie')}
              tableHead={[t('reports.item'), t('reports.qty'), t('reports.amount'), t('analysis.share')]}
              tableRows={allItems.map((s) => ({ key: s.name, cells: [s.name, s.quantity, money(s.amount), `${s.share.toFixed(1)}%`] }))}
              tableFoot={[t('analysis.total'), itemsTotal.quantity, money(itemsTotal.amount), allItems.length > 0 ? '100.0%' : '0.0%']}
              note={t('analysis.itemAmountsNote')}
            >
              {renderPie(itemSlices, () => setShowOther((v) => !v))}
              {showOther && otherItems.length > 0 && (
                <div className="table-responsive mt-2">
                  <table className="table table-sm align-middle mb-0" aria-label={t('analysis.itemsInOther')}>
                    <thead>
                      <tr>
                        <th scope="col">{t('reports.item')}</th>
                        <th scope="col" className="text-end">{t('reports.qty')}</th>
                        <th scope="col" className="text-end">{t('reports.amount')}</th>
                        <th scope="col" className="text-end">{t('analysis.share')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {otherItems.map((x) => (
                        <tr key={x.name}>
                          <td>{x.name}</td>
                          <td className="text-end">{x.quantity}</td>
                          <td className="text-end">{money(x.amount)}</td>
                          <td className="text-end">{x.share.toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </ChartCard>

            <ChartCard
              title={t('analysis.chart.categories')}
              tableHead={[t('reports.category'), t('reports.amount'), t('analysis.share')]}
              tableRows={allCategories.map((c) => ({ key: c.name, cells: [c.name, money(c.amount), `${Number(c.share).toFixed(1)}%`] }))}
              tableFoot={[t('analysis.total'), money(allCategories.reduce((s, c) => s + Number(c.amount), 0)), allCategories.length > 0 ? '100.0%' : '0.0%']}
            >
              {renderPie(categorySlices)}
            </ChartCard>

            <ChartCard
              title={t('analysis.chart.payments')}
              tableHead={[t('reports.method'), t('reports.amount'), t('analysis.share')]}
              tableRows={data.payments.map((p) => ({ key: p.name, cells: [p.name, money(p.amount), `${Number(p.share).toFixed(1)}%`] }))}
            >
              {renderPie(data.payments)}
            </ChartCard>

            <ChartCard
              title={t('analysis.chart.weekdayWeekend')}
              tableHead={[t('analysis.period'), t('reports.bills'), t('analysis.avgPerDay')]}
              tableRows={wkWeData.map((w) => ({ key: w.label, cells: [w.label, w.bills, money(w.averagePerDay)] }))}
            >
              <div className="ana-chart-box">
                <ResponsiveContainer width="100%" height={240} initialDimension={{ width: 420, height: 240 }}>
                  <BarChart data={wkWeData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis />
                    <Tooltip formatter={(val) => money(val)} />
                    <Bar dataKey="averagePerDay" fill={PALETTE[1]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title={t('analysis.chart.dayOfWeek')}
              tableHead={[t('reports.date'), t('analysis.avgBills'), t('analysis.avgPerDay')]}
              tableRows={data.dayOfWeek.map((d) => ({ key: d.day, cells: [d.day, d.averageBills, money(d.averageSales)] }))}
            >
              <div className="ana-chart-box">
                <ResponsiveContainer width="100%" height={240} initialDimension={{ width: 420, height: 240 }}>
                  <BarChart data={data.dayOfWeek}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="day" tickFormatter={(v) => String(v).slice(0, 3)} />
                    <YAxis />
                    <Tooltip formatter={(val) => money(val)} />
                    <Bar dataKey="averageSales" fill={PALETTE[2]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title={t('analysis.chart.hours')}
              tableHead={[t('reports.hour'), t('reports.bills'), t('reports.total')]}
              tableRows={hourData.map((h) => ({ key: h.label, cells: [h.label, h.bills, money(h.sales)] }))}
            >
              <div className="ana-chart-box">
                <ResponsiveContainer width="100%" height={240} initialDimension={{ width: 420, height: 240 }}>
                  <BarChart data={hourData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="bills" fill={PALETTE[3]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <section className="pos-card p-3" aria-label={t('reports.topItems')}>
            <h2 className="h5">{t('reports.topItems')}</h2>
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">{t('reports.item')}</th>
                    <th scope="col" className="text-end">{t('reports.qty')}</th>
                    <th scope="col" className="text-end">{t('analysis.weekday')}</th>
                    <th scope="col" className="text-end">{t('analysis.weekend')}</th>
                    <th scope="col" className="text-end">{t('reports.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topItems.map((i) => (
                    <tr key={i.name}>
                      <td>{i.name}</td>
                      <td className="text-end">{i.quantity}</td>
                      <td className="text-end">{i.weekdayQuantity}</td>
                      <td className="text-end">{i.weekendQuantity}</td>
                      <td className="text-end">{money(i.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="ana-grid">
            <section className="pos-card p-3" aria-label={t('analysis.risingTitle')}>
              <h2 className="h5">{t('analysis.risingTitle')}</h2>
              {data.movers.rising.length === 0 ? <p className="pos-hint mb-0">{t('analysis.noMovers')}</p> : (
                <ul className="list-unstyled mb-0">
                  {data.movers.rising.map((m) => (
                    <li key={m.name} className="d-flex justify-content-between py-1 border-bottom">
                      <span>{m.name}</span>
                      <span className="text-success fw-semibold">{m.previousQuantity} → {m.quantity} (+{m.change})</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="pos-card p-3" aria-label={t('analysis.fallingTitle')}>
              <h2 className="h5">{t('analysis.fallingTitle')}</h2>
              {data.movers.falling.length === 0 ? <p className="pos-hint mb-0">{t('analysis.noMovers')}</p> : (
                <ul className="list-unstyled mb-0">
                  {data.movers.falling.map((m) => (
                    <li key={m.name} className="d-flex justify-content-between py-1 border-bottom">
                      <span>{m.name}</span>
                      <span className="text-danger fw-semibold">{m.previousQuantity} → {m.quantity} ({m.change})</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
