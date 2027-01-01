// OFFA17: the activity log of the phone, as in Shared/AppDbContext.Audit.cs: who changed the menu, a table, a setting or the staff, from what
// to what, and what a manager allowed. store.js tells every change (watch); the page is ActivityLogPage.jsx. Of bills only what changes money
// afterwards is written down, a normal sale is not; the newest 5,000 lines stay.
import { rupees } from './money.js';
import { insert, one, read, watch } from './store.js';
import { user } from './staff.js';

const MOST_ROWS = 5000;
const yes = (v) => (v == null ? v : Boolean(v));
const nameIn = (table) => (id, db) => (id == null ? null : one(db, `SELECT name FROM ${table} WHERE id = ?`, [id])?.name ?? null);
const percent = (v) => (v == null ? v : v / 100);
const money = (v) => (v == null ? v : rupees(v));

// table: [name of the type on the server, { column: [name on the server, how to show it] }]
const SEEN = {
  item: ['MenuItem', { name: ['Name'], price: ['Price', money], category_id: ['Category', nameIn('category')], description: ['Description'], veg: ['IsVeg', yes], available: ['IsAvailable', yes], rate: ['TaxRate', percent],
    sort: ['SortOrder'], code: ['ShortCode'], favorite: ['IsFavorite', yes], unit: ['SellUnit'], bogo: ['BuyOneGetOne', yes], outside_gst: ['OutsideGst', yes], station_id: ['Station', nameIn('station')], deleted: ['IsDeleted', yes] }],
  category: ['MenuCategory', { name: ['Name'], sort: ['SortOrder'], active: ['IsActive', yes], opens: ['AvailableFrom'], closes: ['AvailableTo'] }],
  dining_table: ['RestaurantTable', { number: ['TableNumber'], sort: ['SortOrder'], active: ['IsActive', yes], section: ['Section'] }],
  person: ['AppUser', { name: ['DisplayName'], role: ['Role'], active: ['IsActive', yes], proof: ['Pin', (v, db, old) => (old ? 'old' : 'new')] }],
  bill: ['Bill', { total: ['Total', money], discount: ['DiscountAmount', money], void_reason: ['VoidReason'], void_by: ['VoidApprovedBy'] }, 'number'],
  orders: ['KitchenOrder', { cancel_reason: ['CancelReason'] }],
};
const SETTINGS = { store: 'Store', billing: 'Settings', outlet: 'Settings', dues: 'Settings', advance: 'Settings', loyalty: 'Settings', finger: 'Fingerprint', kitchen: 'KitchenScreen', review: 'GoogleReviewUrl', 'guest-feedback': 'FeedbackOnBill', 'reprint-pin': 'ReprintNeedsPin', 'discount-limit': 'CashierMaxDiscountPercent' };
const ONLY_CHANGES = ['bill', 'orders'];

function write(db, at, action, type, entity, details) {
  const id = insert(db, 'audit', { at: at.toISOString(), who: user(db).name, action, type, entity: entity === null ? null : String(entity), details: JSON.stringify(details) });
  if (id % 200 === 0) db.run('DELETE FROM audit WHERE id <= ?', [id - MOST_ROWS]);
}

function changesOf(db, columns, before, after) {
  const list = Object.entries(columns).filter(([column]) => (before ? column in after && before[column] !== after[column] : after[column] != null))
    .map(([column, [name, show = (v) => v]]) => [name, [before ? show(before[column], db, true) : null, show(after[column], db, false)]]);
  return list.length ? Object.fromEntries(list) : null;
}

// Before the first set-up nothing is written: those are the starter items, not somebody's change.
export function startLog(db, now) {
  if (read(db, 'set-up') === null) { watch(db, null); return; }
  watch(db, {
    row(table, id, before, after) {
      if (!SEEN[table] || (!before && ONLY_CHANGES.includes(table))) return;
      const [type, columns, called = 'id'] = SEEN[table];
      const changes = changesOf(db, columns, before, after);
      if (!changes) return;
      const action = !before ? 'Created' : table === 'orders' ? 'Cancelled' : after.deleted === 1 ? 'Deleted' : 'Changed';
      write(db, now, action, type, before?.[called] ?? id, { changes });
    },
    setting(key, before, after) {
      if (!SETTINGS[key] || JSON.stringify(before) === JSON.stringify(after)) return;
      const text = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
      write(db, now, 'Changed', 'Outlet', 1, { changes: { [SETTINGS[key]]: [text(before ?? (after !== null && typeof after === 'object' ? {} : null)), text(after)] } });
    },
    sees: (table) => table in SEEN,
    note: (action, type, entity, details) => write(db, now, action, type, entity, details),
  });
}

export function log(db, { take, type }) {
  const most = Math.min(Math.max(Math.trunc(Number(take)) || 100, 1), 500);
  const only = type?.trim();
  return db.all(`SELECT * FROM audit ${only ? 'WHERE type = ?' : ''} ORDER BY id DESC LIMIT ${most}`, only ? [only] : [])
    .map((r) => ({ id: r.id, createdAt: r.at, by: r.who, action: r.action, entityType: r.type, entityId: r.entity, details: r.details, support: false }));
}
