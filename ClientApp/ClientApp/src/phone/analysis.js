// OFFA18: the page Analysis on the phone, with the fields, sums and words of Modules/Billing/SalesAnalysis.cs. The database adds up a day or a
// dish at a time, so that two years of bills stay quick on a small phone.
import { bad } from './refuse.js';
import { divide, rupees } from './money.js';
import { businessDate, indiaHour, isDate } from './shop.js';

const DAY = 86400000;
const MOST_DAYS = 731;
const GROUPS = ['day', 'week', 'month', 'year'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const add = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
const weekday = (date) => (new Date(date).getUTCDay() + 6) % 7; // 0 = Monday
const isWeekend = (date) => weekday(date) > 4;
const share = (part, all) => divide(part * 1000, all) / 10;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function asked(db, { from, to, groupBy }, now) {
  if (from && !isDate(from)) bad('Use from=YYYY-MM-DD.');
  if (to && !isDate(to)) bad('Use to=YYYY-MM-DD.');
  const start = from || to || businessDate(db, now);
  const end = to || start;
  if (end < start) bad('The end date is before the start date.');
  const days = (Date.parse(end) - Date.parse(start)) / DAY + 1;
  if (days > MOST_DAYS) bad('Choose up to two years.');
  const group = groupBy?.trim().toLowerCase() || (days <= 62 ? 'day' : days <= 182 ? 'week' : 'month');
  if (!GROUPS.includes(group)) bad('Choose day, week, month or year.');
  return { start, end, days, group };
}

const startOf = (date, group) => (group === 'week' ? add(date, -weekday(date)) : group === 'month' ? `${date.slice(0, 7)}-01` : group === 'year' ? `${date.slice(0, 4)}-01-01` : date);
const labelOf = (date, group) => {
  const month = MONTHS[Number(date.slice(5, 7)) - 1];
  return group === 'month' ? `${month} ${date.slice(0, 4)}` : group === 'year' ? date.slice(0, 4) : `${date.slice(8)} ${month}`;
};

// Every day from start to end, also the days without a bill. sales is what came in minus the credit notes, in paise.
function everyDay(start, end, bills, credit) {
  const list = [];
  for (let date = start; date <= end; date = add(date, 1)) {
    const day = bills.get(date) ?? { n: 0, total: 0 };
    list.push({ date, bills: day.n, gross: day.total, credit: credit.get(date) ?? 0, sales: day.total - (credit.get(date) ?? 0) });
  }
  return list;
}
const sumOf = (days, key) => days.reduce((sum, d) => sum + d[key], 0);

function totalsOf(days, itemsSold) {
  const [sales, bills] = [sumOf(days, 'sales'), sumOf(days, 'bills')];
  return { sales: rupees(sales), bills, averageBill: bills ? rupees(divide(sales, bills)) : 0, itemsSold, grossSales: rupees(sumOf(days, 'gross')), creditTotal: rupees(sumOf(days, 'credit')) };
}
const changeOf = (now, before) => (before === 0 ? null : share(now - before, before));

function split(days) {
  const sales = sumOf(days, 'sales');
  return { days: days.length, sales: rupees(sales), bills: sumOf(days, 'bills'), averagePerDay: days.length ? rupees(divide(sales, days.length)) : 0 };
}

const isOther = (r) => r.name.toLowerCase() === 'other';
const totalOf = (rows) => rows.reduce((sum, r) => sum + r.amount, 0);
const slice = (all) => (r) => ({ name: r.name, amount: rupees(r.amount), share: share(r.amount, all) });
const largest = (a, b) => b.amount - a.amount || byText(a.name, b.name);
const allSlices = (rows) => [...rows].sort(largest).map(slice(totalOf(rows)));

// At most 6 and the rest as Other. The shares together are 100: what rounding lost goes to the largest.
function slices(rows) {
  const all = totalOf(rows);
  if (all <= 0) return [];
  const named = rows.filter((r) => !isOther(r)).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'en'));
  const other = totalOf(named.slice(6)) + totalOf(rows.filter(isOther));
  const list = [...named.slice(0, 6), ...(other > 0 ? [{ name: 'Other', amount: other }] : [])].map(slice(all));
  const left = 1000 - list.reduce((sum, s) => sum + Math.round(s.share * 10), 0);
  if (left !== 0 && Math.abs(left) <= 5) {
    const top = list.reduce((best, s) => (s.amount > best.amount ? s : best));
    top.share = (Math.round(top.share * 10) + left) / 10;
  }
  return list;
}

function dishes(rows, start) {
  const list = new Map();
  rows.forEach((r) => {
    const d = list.get(r.name) ?? { name: r.name, quantity: 0, amount: 0, weekendQuantity: 0, before: 0 };
    if (r.date < start) d.before += r.quantity;
    else { d.quantity += r.quantity; d.amount += r.amount; d.weekendQuantity += isWeekend(r.date) ? r.quantity : 0; d.sold = true; }
    list.set(r.name, d);
  });
  return [...list.values()];
}
function movers(list) {
  const moved = list.filter((d) => (d.quantity >= 5 || d.before >= 5) && d.quantity !== d.before)
    .map((d) => ({ name: d.name, quantity: d.quantity, previousQuantity: d.before, change: d.quantity - d.before }));
  const name = (a, b) => a.name.localeCompare(b.name, 'en');
  return {
    rising: moved.filter((d) => d.change > 0).sort((a, b) => b.change - a.change || b.quantity - a.quantity || name(a, b)).slice(0, 5),
    falling: moved.filter((d) => d.change < 0).sort((a, b) => a.change - b.change || b.previousQuantity - a.previousQuantity || name(a, b)).slice(0, 5),
  };
}

export function analysis(db, query, now) {
  const { start, end, days, group } = asked(db, query, now);
  const before = add(start, -days);
  const [IN, was] = ["b.date >= ? AND b.date <= ? AND b.status <> 'Void'", [before, end]];
  const bills = new Map(db.all(`SELECT b.date, COUNT(*) AS n, SUM(b.total) AS total FROM bill b WHERE ${IN} GROUP BY b.date`, was).map((r) => [r.date, r]));
  const credit = new Map(db.all('SELECT c.date, SUM(b.total) AS total FROM credit_note c JOIN bill b ON b.id = c.bill_id WHERE c.date >= ? AND c.date <= ? GROUP BY c.date', was).map((r) => [r.date, r.total]));
  const list = dishes(db.all(`SELECT l.name, b.date, SUM(l.quantity) AS quantity, SUM(l.amount) AS amount FROM bill_line l JOIN bill b ON b.id = l.bill_id
    WHERE ${IN} AND l.kind IS NULL GROUP BY l.name, b.date`, was), start);
  const groups = new Map();
  db.all(`SELECT CASE WHEN i.open = 1 THEN 'Open items' ELSE c.name END AS name, SUM(i.quantity * i.price) AS amount FROM bill b JOIN order_item i ON i.order_id = b.order_id
    LEFT JOIN item m ON m.id = i.item_id LEFT JOIN category c ON c.id = m.category_id WHERE ${IN} GROUP BY 1`, [start, end])
    .forEach((r) => { const name = r.name?.trim() || 'Other'; groups.set(name, (groups.get(name) ?? 0) + r.amount); });
  const categories = [...groups].map(([name, amount]) => ({ name, amount })).filter((r) => r.amount > 0);
  const payments = db.all(`SELECT p.method AS name, SUM(p.amount) AS amount FROM payment p JOIN bill b ON b.id = p.bill_id WHERE ${IN} GROUP BY p.method`, [start, end]).filter((r) => r.amount > 0);
  // The first 13 letters of the time are the hour in UTC, the next 2 the minute: India is 5 and a half hours later.
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, bills: 0, sales: 0 }));
  db.all(`SELECT substr(b.issued_at, 12, 2) AS h, CASE WHEN substr(b.issued_at, 15, 2) < '30' THEN '00' ELSE '30' END AS m, COUNT(*) AS n, SUM(b.total) AS total FROM bill b WHERE ${IN} GROUP BY 1, 2`, [start, end])
    .forEach((r) => { const h = hours[indiaHour(`2000-01-01T${r.h}:${r.m}:00Z`)]; h.bills += r.n; h.sales += r.total; });

  const [current, previous] = [everyDay(start, end, bills, credit), everyDay(before, add(start, -1), bills, credit)];
  const series = new Map();
  current.forEach((d) => {
    const key = startOf(d.date, group);
    const s = series.get(key) ?? { label: labelOf(key, group), start: key, sales: 0, bills: 0 };
    series.set(key, { ...s, sales: s.sales + d.sales, bills: s.bills + d.bills });
  });
  const sold = (key) => list.reduce((sum, d) => sum + d[key], 0);
  return {
    from: start, to: end, groupBy: group, totals: totalsOf(current, sold('quantity')), previous: totalsOf(previous, sold('before')),
    changePercent: { sales: changeOf(sumOf(current, 'sales'), sumOf(previous, 'sales')), bills: changeOf(sumOf(current, 'bills'), sumOf(previous, 'bills')) },
    series: [...series.values()].map((s) => ({ ...s, sales: rupees(s.sales) })),
    topItems: list.filter((d) => d.sold).sort((a, b) => b.amount - a.amount || b.quantity - a.quantity || byText(a.name, b.name))
      .map((d) => ({ name: d.name, quantity: d.quantity, amount: rupees(d.amount), weekdayQuantity: d.quantity - d.weekendQuantity, weekendQuantity: d.weekendQuantity })),
    categories: slices(categories), payments: slices(payments),
    weekdayWeekend: { weekday: split(current.filter((d) => !isWeekend(d.date))), weekend: split(current.filter((d) => isWeekend(d.date))) },
    dayOfWeek: DAYS.map((day, n) => {
      const some = current.filter((d) => weekday(d.date) === n);
      return { day, averageSales: some.length ? rupees(divide(sumOf(some, 'sales'), some.length)) : 0, averageBills: some.length ? divide(sumOf(some, 'bills') * 10, some.length) / 10 : 0 };
    }),
    hours: hours.map((h) => ({ ...h, sales: rupees(h.sales) })), movers: movers(list), allCategories: allSlices(categories),
  };
}
