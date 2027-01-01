// OFFA1b: where the phone keeps everything, SQLite. db is a small synchronous adapter, the same for the phone's own SQLite and for the tests:
// { all(sql, params) -> rows, run(sql, params), tx(work) }. Android 8 has SQLite 3.18, so no UPSERT, RETURNING or window functions here.
// Money is whole paise and GST rates are hundredths (5% = 500), like money.js. Paid bills are never deleted, only voided.

export const SCHEMA = 1;

export const TABLES = {
  setting: 'key TEXT PRIMARY KEY, value TEXT NOT NULL',
  counter: 'key TEXT PRIMARY KEY, value INTEGER NOT NULL',
  category: 'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sort INTEGER NOT NULL, active INTEGER NOT NULL, opens TEXT, closes TEXT',
  item: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price INTEGER NOT NULL, category_id INTEGER, description TEXT, veg INTEGER NOT NULL,
    available INTEGER NOT NULL, rate INTEGER NOT NULL, sort INTEGER NOT NULL, favorite INTEGER NOT NULL DEFAULT 0, code TEXT,
    outside_gst INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT 'piece', bogo INTEGER NOT NULL DEFAULT 0, station_id INTEGER`,
  person: 'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL, proof TEXT NOT NULL',
  audit: 'id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, who TEXT NOT NULL, action TEXT NOT NULL, type TEXT NOT NULL, entity TEXT, details TEXT NOT NULL',
  station: 'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sort INTEGER NOT NULL, active INTEGER NOT NULL',
  menu_card: 'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sort INTEGER NOT NULL, active INTEGER NOT NULL, category_ids TEXT',
  orders: `id INTEGER PRIMARY KEY AUTOINCREMENT, token INTEGER NOT NULL, status TEXT NOT NULL, type TEXT NOT NULL, customer_name TEXT, customer_phone TEXT,
    date TEXT NOT NULL, created_at TEXT NOT NULL, version INTEGER NOT NULL, cancel_reason TEXT, client_id TEXT UNIQUE, taken_by TEXT, free_reason TEXT, ready_at TEXT, table_id INTEGER, freed_at TEXT, done_at TEXT, called_at TEXT,
    address TEXT, guests INTEGER`,
  advance_order: `id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL, address TEXT, due TEXT NOT NULL,
    items TEXT NOT NULL, items_text TEXT NOT NULL, value INTEGER NOT NULL, note TEXT, status TEXT NOT NULL, order_id INTEGER, released_at TEXT, problem TEXT, cancel_reason TEXT,
    client_id TEXT UNIQUE, version INTEGER NOT NULL`,
  advance_payment: `id INTEGER PRIMARY KEY AUTOINCREMENT, advance_id INTEGER NOT NULL, method TEXT NOT NULL, amount INTEGER NOT NULL, reference TEXT, at TEXT NOT NULL,
    bill_id INTEGER, used INTEGER`,
  reservation: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, people INTEGER NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, at TEXT NOT NULL,
    table_id INTEGER, note TEXT, status TEXT NOT NULL`,
  dining_table: 'id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL, active INTEGER NOT NULL, sort INTEGER NOT NULL, section TEXT',
  order_item: `id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, item_id INTEGER NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL,
    rate INTEGER NOT NULL, outside_gst INTEGER NOT NULL, quantity INTEGER NOT NULL, note TEXT, round INTEGER NOT NULL, open INTEGER NOT NULL,
    free INTEGER NOT NULL DEFAULT 0, size_id INTEGER, extra_ids TEXT, choice_ids TEXT, options TEXT, grams INTEGER, includes TEXT, station_id INTEGER, station TEXT`,
  bill: `id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, number TEXT NOT NULL UNIQUE, seq INTEGER NOT NULL, date TEXT NOT NULL,
    issued_at TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL, tax_mode TEXT NOT NULL, included INTEGER NOT NULL, outside_gst INTEGER NOT NULL,
    items_total INTEGER NOT NULL, discount INTEGER NOT NULL, taxable INTEGER NOT NULL, cgst INTEGER NOT NULL, sgst INTEGER NOT NULL,
    round_off INTEGER NOT NULL, total INTEGER NOT NULL, packing INTEGER NOT NULL, delivery INTEGER NOT NULL, label TEXT NOT NULL, token INTEGER NOT NULL,
    customer_name TEXT, customer_phone TEXT, buyer_gstin TEXT, buyer_address TEXT, cashier TEXT, shop TEXT NOT NULL, prints INTEGER NOT NULL DEFAULT 0,
    paid_at TEXT, void_reason TEXT, voided_at TEXT, free_value INTEGER NOT NULL DEFAULT 0, free_reason TEXT, points_earned INTEGER, points_balance INTEGER, bogo INTEGER NOT NULL DEFAULT 0,
    bogo_value INTEGER NOT NULL DEFAULT 0, off_category INTEGER, off_category_name TEXT, off_category_percent REAL, off_reason TEXT, coupon_id INTEGER, coupon_code TEXT,
    coupon_counted INTEGER NOT NULL DEFAULT 0, group_name TEXT, group_percent REAL, address TEXT, guests INTEGER, waiter TEXT, void_by TEXT`,
  bill_line: `id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL, item_id INTEGER, name TEXT NOT NULL, quantity INTEGER NOT NULL,
    price INTEGER NOT NULL, rate INTEGER NOT NULL, amount INTEGER NOT NULL, discount INTEGER NOT NULL, taxable INTEGER NOT NULL, cgst INTEGER NOT NULL,
    sgst INTEGER NOT NULL, kind TEXT, free INTEGER NOT NULL DEFAULT 0, options TEXT, offer INTEGER NOT NULL DEFAULT 0`,
  payment: `id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL, method TEXT NOT NULL, amount INTEGER NOT NULL, tendered INTEGER, change INTEGER,
    reference TEXT, at TEXT NOT NULL`,
  shift: `id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, opened_at TEXT NOT NULL, opening INTEGER NOT NULL, cash_sales INTEGER, expected INTEGER,
    counted INTEGER, closed_at TEXT, note TEXT, version INTEGER NOT NULL`,
  cash_move: `id INTEGER PRIMARY KEY AUTOINCREMENT, shift_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL`,
  expense: `id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL, paid_from TEXT NOT NULL, note TEXT,
    at TEXT NOT NULL, corrects_id INTEGER`,
  customer: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, at TEXT NOT NULL, points INTEGER NOT NULL DEFAULT 0,
    visits INTEGER NOT NULL DEFAULT 0, spent INTEGER NOT NULL DEFAULT 0, last_visit TEXT, group_id INTEGER, email TEXT, birthday_day INTEGER, birthday_month INTEGER,
    anniversary_day INTEGER, anniversary_month INTEGER, no_messages INTEGER NOT NULL DEFAULT 0, favourite INTEGER NOT NULL DEFAULT 0`,
  point_move: `id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, bill_id INTEGER, kind TEXT NOT NULL, points INTEGER NOT NULL, balance INTEGER NOT NULL,
    at TEXT NOT NULL, note TEXT`,
  item_option: `id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, sort INTEGER NOT NULL,
    available INTEGER NOT NULL`,
  choice_group: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, least INTEGER NOT NULL, most INTEGER NOT NULL, sort INTEGER NOT NULL, available INTEGER NOT NULL,
    choices TEXT NOT NULL`,
  item_group: 'id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, group_id INTEGER NOT NULL, sort INTEGER NOT NULL',
  coupon: `id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, value INTEGER NOT NULL, min_bill INTEGER, max_discount INTEGER,
    valid_from TEXT, valid_to TEXT, max_uses INTEGER, used INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL`,
  stock_item: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT NOT NULL, quantity INTEGER NOT NULL, low INTEGER NOT NULL, cost INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0`,
  stock_move: `id INTEGER PRIMARY KEY AUTOINCREMENT, stock_id INTEGER NOT NULL, kind TEXT NOT NULL, change INTEGER NOT NULL, after INTEGER NOT NULL, cost INTEGER, note TEXT,
    supplier TEXT, order_id INTEGER, expires TEXT, batch TEXT, remaining INTEGER, at TEXT NOT NULL, who TEXT`,
  recipe_line: 'id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, stock_id INTEGER NOT NULL, quantity INTEGER NOT NULL',
  stock_link: 'id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL UNIQUE, stock_id INTEGER NOT NULL',
  guest_group: 'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, percent INTEGER NOT NULL',
  combo_part: 'id INTEGER PRIMARY KEY AUTOINCREMENT, combo_id INTEGER NOT NULL, part_id INTEGER NOT NULL, quantity INTEGER NOT NULL',
  picture: 'id INTEGER PRIMARY KEY, type TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, credit TEXT, credit_url TEXT',
  // Grocery (phone/grocery, OFFA19): quantities in thousandths.
  g_product: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, local_name TEXT, short_code TEXT, plu INTEGER, category TEXT, brand TEXT, hsn TEXT, rate INTEGER NOT NULL,
    mrp INTEGER NOT NULL, price INTEGER NOT NULL, cost INTEGER, unit TEXT NOT NULL, active INTEGER NOT NULL, reorder INTEGER, bill_names TEXT`,
  g_code: 'id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, code TEXT NOT NULL UNIQUE',
  g_discount: 'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, percent INTEGER NOT NULL, most INTEGER, active INTEGER NOT NULL',
  g_offer: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL, product_id INTEGER NOT NULL, buy INTEGER NOT NULL, free INTEGER NOT NULL, price INTEGER,
    active INTEGER NOT NULL`,
  g_rule: `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, scope TEXT NOT NULL, product_id INTEGER, category TEXT, brand TEXT, kind TEXT NOT NULL, price INTEGER,
    percent INTEGER, starts TEXT, ends TEXT, active INTEGER NOT NULL`,
  g_sale: `id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT NOT NULL, hold_name TEXT, year INTEGER, number INTEGER, bill_no TEXT, day TEXT, mrp_total INTEGER NOT NULL, gross INTEGER NOT NULL,
    discount_name TEXT, discount_id INTEGER, discount INTEGER NOT NULL, round_off INTEGER NOT NULL, total INTEGER NOT NULL, saving INTEGER NOT NULL, cash INTEGER NOT NULL, upi INTEGER NOT NULL,
    khata INTEGER NOT NULL, change INTEGER NOT NULL, customer_id INTEGER, shift_id INTEGER, person INTEGER, who TEXT, created_at TEXT NOT NULL, paid_at TEXT, UNIQUE (year, number)`,
  g_sale_line: `id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL, product_id INTEGER NOT NULL, name TEXT NOT NULL, local_name TEXT, hsn TEXT, rate INTEGER NOT NULL, unit TEXT NOT NULL,
    quantity INTEGER NOT NULL, mrp INTEGER NOT NULL, price INTEGER NOT NULL, total INTEGER NOT NULL, offer TEXT, offer_saving INTEGER NOT NULL, taxable INTEGER NOT NULL, tax INTEGER NOT NULL`,
  g_stock: `id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, kind TEXT NOT NULL, quantity INTEGER NOT NULL, sale_id INTEGER, purchase_id INTEGER, note TEXT, reason TEXT,
    cost_value INTEGER, at TEXT NOT NULL, who TEXT`,
  g_purchase: `id INTEGER PRIMARY KEY AUTOINCREMENT, supplier TEXT NOT NULL, supplier_key TEXT NOT NULL, bill_no TEXT NOT NULL, bill_date TEXT NOT NULL, note TEXT, total INTEGER NOT NULL,
    order_id INTEGER, cancelled_at TEXT, cancelled_by TEXT, reason TEXT, at TEXT NOT NULL, who TEXT NOT NULL`,
  g_purchase_line: `id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id INTEGER NOT NULL, product_id INTEGER NOT NULL, quantity INTEGER NOT NULL, cost INTEGER NOT NULL, mrp INTEGER,
    total INTEGER NOT NULL, batch TEXT, expiry TEXT`,
  g_batch: `id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, batch TEXT, expiry TEXT NOT NULL, quantity INTEGER NOT NULL, written_off INTEGER NOT NULL, purchase_id INTEGER,
    at TEXT NOT NULL`,
  g_take: `id INTEGER PRIMARY KEY AUTOINCREMENT, number INTEGER NOT NULL, category TEXT, note TEXT, status TEXT NOT NULL, products INTEGER NOT NULL, zeroed INTEGER NOT NULL,
    short_value INTEGER NOT NULL, extra_value INTEGER NOT NULL, at TEXT NOT NULL, who TEXT NOT NULL, posted_at TEXT`,
  g_take_count: 'id INTEGER PRIMARY KEY AUTOINCREMENT, take_id INTEGER NOT NULL, product_id INTEGER NOT NULL, quantity INTEGER NOT NULL, before INTEGER NOT NULL',
  g_order: `id INTEGER PRIMARY KEY AUTOINCREMENT, number INTEGER NOT NULL, supplier TEXT NOT NULL, phone TEXT, expected TEXT, note TEXT, status TEXT NOT NULL, total INTEGER NOT NULL,
    at TEXT NOT NULL, who TEXT NOT NULL, sent_at TEXT, closed_at TEXT`,
  g_order_line: 'id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, product_id INTEGER NOT NULL, quantity INTEGER NOT NULL, cost INTEGER, received INTEGER NOT NULL',
  g_return: `id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL, number INTEGER NOT NULL, amount INTEGER NOT NULL, refund TEXT NOT NULL, reason TEXT NOT NULL, shift_id INTEGER,
    year INTEGER NOT NULL, credit_number INTEGER NOT NULL, credit_no TEXT NOT NULL, at TEXT NOT NULL, person INTEGER NOT NULL, who TEXT NOT NULL, UNIQUE (year, credit_number)`,
  g_return_line: `id INTEGER PRIMARY KEY AUTOINCREMENT, return_id INTEGER NOT NULL, position INTEGER NOT NULL, product_id INTEGER NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL,
    quantity INTEGER NOT NULL, amount INTEGER NOT NULL`,
  g_customer: 'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, most INTEGER NOT NULL, active INTEGER NOT NULL, note TEXT, reminded_at TEXT',
  g_khata: `id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, mode TEXT, sale_id INTEGER, note TEXT, shift_id INTEGER,
    corrects INTEGER, at TEXT NOT NULL, who TEXT`,
  g_shift: `id INTEGER PRIMARY KEY AUTOINCREMENT, person INTEGER NOT NULL, name TEXT NOT NULL, opened_at TEXT NOT NULL, opening INTEGER NOT NULL, closed_at TEXT, closed_by TEXT, expected INTEGER,
    counted INTEGER, difference INTEGER, counts TEXT, note TEXT`,
  g_cash: 'id INTEGER PRIMARY KEY AUTOINCREMENT, shift_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL, who TEXT NOT NULL',
  g_void: `id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, name TEXT, product_id INTEGER, sale_id INTEGER, quantity INTEGER NOT NULL, amount INTEGER NOT NULL, lines INTEGER NOT NULL,
    reason TEXT, person INTEGER NOT NULL, who TEXT NOT NULL, approved_by TEXT, shift_id INTEGER, at TEXT NOT NULL`,
  feedback: `id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, text TEXT NOT NULL, page TEXT NOT NULL, who TEXT NOT NULL,
    role TEXT NOT NULL, language TEXT NOT NULL, at TEXT NOT NULL, sent_at TEXT, status TEXT NOT NULL, answer TEXT, answered_at TEXT`,
  bill_link: 'id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE, feedback INTEGER NOT NULL, sent TEXT',
  rating: 'id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL UNIQUE, stars INTEGER NOT NULL, comment TEXT, at TEXT NOT NULL',
  credit_note: `id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL UNIQUE, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL, at TEXT NOT NULL, reason TEXT NOT NULL,
    refund_method TEXT, refund INTEGER NOT NULL, approved_by TEXT`,
  tip: `id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL, token INTEGER NOT NULL, date TEXT NOT NULL, method TEXT NOT NULL, amount INTEGER NOT NULL,
    waiter TEXT NOT NULL, at TEXT NOT NULL`,
  due: 'bill_id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL, at TEXT NOT NULL, amount INTEGER NOT NULL',
};

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS ix_advance_due ON advance_order (due)',
  'CREATE INDEX IF NOT EXISTS ix_advance_order ON advance_order (order_id)',
  'CREATE INDEX IF NOT EXISTS ix_reservation_at ON reservation (at)',
  'CREATE INDEX IF NOT EXISTS ix_orders_table ON orders (table_id, date)',
  'CREATE INDEX IF NOT EXISTS ix_orders_date ON orders (date)',
  'CREATE INDEX IF NOT EXISTS ix_order_item ON order_item (order_id)',
  'CREATE INDEX IF NOT EXISTS ix_bill_date ON bill (date)',
  // One bill per order that counts, whatever the screens do.
  "CREATE UNIQUE INDEX IF NOT EXISTS ux_bill_order ON bill (order_id) WHERE status <> 'Void'",
  'CREATE INDEX IF NOT EXISTS ix_bill_line ON bill_line (bill_id)',
  'CREATE INDEX IF NOT EXISTS ix_payment ON payment (bill_id)',
  'CREATE INDEX IF NOT EXISTS ix_payment_at ON payment (at)',
  'CREATE INDEX IF NOT EXISTS ix_cash_move ON cash_move (shift_id)',
  'CREATE INDEX IF NOT EXISTS ix_expense_date ON expense (date)',
  'CREATE INDEX IF NOT EXISTS ix_due_customer ON due (customer_id)',
  'CREATE INDEX IF NOT EXISTS ix_item_option ON item_option (item_id)',
  'CREATE INDEX IF NOT EXISTS ix_item_group ON item_group (item_id)',
  'CREATE INDEX IF NOT EXISTS ix_credit_note_date ON credit_note (date)',
  'CREATE INDEX IF NOT EXISTS ix_tip_date ON tip (date)',
  'CREATE INDEX IF NOT EXISTS ix_point_move ON point_move (customer_id)',
  'CREATE INDEX IF NOT EXISTS ix_point_move_bill ON point_move (bill_id)',
  'CREATE INDEX IF NOT EXISTS ix_stock_move ON stock_move (stock_id, at)',
  'CREATE INDEX IF NOT EXISTS ix_stock_move_order ON stock_move (order_id)',
  'CREATE INDEX IF NOT EXISTS ix_recipe_line ON recipe_line (item_id)',
  'CREATE INDEX IF NOT EXISTS ix_combo_part ON combo_part (combo_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_code ON g_code (product_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_sale_line ON g_sale_line (sale_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_sale_paid ON g_sale (paid_at)',
  'CREATE INDEX IF NOT EXISTS ix_g_stock ON g_stock (product_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_stock_purchase ON g_stock (purchase_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_purchase_line ON g_purchase_line (purchase_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_purchase_product ON g_purchase_line (product_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_take_count ON g_take_count (take_id, product_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_order_line ON g_order_line (order_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_batch ON g_batch (product_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_return ON g_return (sale_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_return_line ON g_return_line (return_id)',
  'CREATE INDEX IF NOT EXISTS ix_g_khata ON g_khata (customer_id)',
];

// Columns that came later. A shop that already sells, or a file from an older version of the app, gets them here.
// Only SELECT gives rows on Android (ShopDb.kt), so no PRAGMA.
const ADDED = [
  ['orders', 'free_reason', 'TEXT'], ['orders', 'ready_at', 'TEXT'], ['order_item', 'free', 'INTEGER NOT NULL DEFAULT 0'],
  ['bill', 'free_value', 'INTEGER NOT NULL DEFAULT 0'], ['bill', 'free_reason', 'TEXT'], ['bill_line', 'free', 'INTEGER NOT NULL DEFAULT 0'],
  ['item', 'unit', "TEXT NOT NULL DEFAULT 'piece'"], ['order_item', 'size_id', 'INTEGER'], ['order_item', 'extra_ids', 'TEXT'], ['order_item', 'choice_ids', 'TEXT'],
  ['order_item', 'options', 'TEXT'], ['order_item', 'grams', 'INTEGER'], ['order_item', 'includes', 'TEXT'], ['bill_line', 'options', 'TEXT'],
  ['bill', 'points_earned', 'INTEGER'], ['bill', 'points_balance', 'INTEGER'],
  ...['points', 'visits', 'spent', 'no_messages', 'favourite'].map((c) => ['customer', c, 'INTEGER NOT NULL DEFAULT 0']),
  ...['group_id', 'birthday_day', 'birthday_month', 'anniversary_day', 'anniversary_month'].map((c) => ['customer', c, 'INTEGER']),
  ['item', 'bogo', 'INTEGER NOT NULL DEFAULT 0'], ['bill_line', 'offer', 'INTEGER NOT NULL DEFAULT 0'],
  ...['bogo', 'bogo_value', 'coupon_counted'].map((c) => ['bill', c, 'INTEGER NOT NULL DEFAULT 0']), ['bill', 'off_category', 'INTEGER'], ['bill', 'coupon_id', 'INTEGER'],
  ...['off_category_name', 'off_reason', 'coupon_code', 'group_name'].map((c) => ['bill', c, 'TEXT']), ...['off_category_percent', 'group_percent'].map((c) => ['bill', c, 'REAL']),
  ...['freed_at', 'done_at', 'called_at', 'address'].map((c) => ['orders', c, 'TEXT']), ['orders', 'table_id', 'INTEGER'], ['orders', 'guests', 'INTEGER'],
  ['g_product', 'bill_names', 'TEXT'], ['g_customer', 'reminded_at', 'TEXT'], ['picture', 'credit', 'TEXT'], ['picture', 'credit_url', 'TEXT'],
  ['bill', 'address', 'TEXT'], ['bill', 'guests', 'INTEGER'], ['bill', 'waiter', 'TEXT'], ['bill', 'void_by', 'TEXT'],
  ['item', 'station_id', 'INTEGER'], ['order_item', 'station_id', 'INTEGER'], ['order_item', 'station', 'TEXT'],
  ['customer', 'last_visit', 'TEXT'], ['customer', 'email', 'TEXT'],
];

export function prepare(db) {
  db.tx(() => {
    for (const [name, columns] of Object.entries(TABLES)) db.run(`CREATE TABLE IF NOT EXISTS ${name} (${columns})`);
    ADDED.forEach(([table, column, type]) => {
      const { sql } = one(db, "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
      if (!new RegExp(`\\b${column}\\b`).test(sql)) db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    });
    INDEXES.forEach((sql) => db.run(sql));
    if (read(db, 'schema') === null) save(db, 'schema', SCHEMA);
  });
}

export const one = (db, sql, params = []) => db.all(sql, params)[0] ?? null;

// OFFA17: audit.js sees the changes here. watcher: { sees(table), row(table, id, before, after), setting(key, before, after), note(...) } or null.
const WATCHERS = new WeakMap();
export const watch = (db, watcher) => WATCHERS.set(db, watcher);
export const note = (db, ...what) => WATCHERS.get(db)?.note(...what);

export function insert(db, table, row) {
  const keys = Object.keys(row);
  db.run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, Object.values(row));
  const { id } = one(db, 'SELECT last_insert_rowid() AS id');
  WATCHERS.get(db)?.row(table, id, null, row);
  return id;
}

export function change(db, table, id, row) {
  const keys = Object.keys(row);
  const watcher = WATCHERS.get(db);
  const before = watcher?.sees(table) ? one(db, `SELECT * FROM ${table} WHERE id = ?`, [id]) : null;
  db.run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(row), id]);
  if (before) watcher.row(table, id, before, row);
}

export function read(db, key) {
  const row = one(db, 'SELECT value FROM setting WHERE key = ?', [key]);
  return row ? JSON.parse(row.value) : null;
}

export function save(db, key, value) {
  WATCHERS.get(db)?.setting(key, read(db, key), value);
  db.run('INSERT OR REPLACE INTO setting (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);
}

// The next number of a series: tokens of a day, bills of a year. Runs inside the same transaction as the order or bill that takes it.
export function next(db, key, first = 1) {
  const row = one(db, 'SELECT value FROM counter WHERE key = ?', [key]);
  const value = row ? row.value + 1 : first;
  db.run('INSERT OR REPLACE INTO counter (key, value) VALUES (?, ?)', [key, value]);
  return value;
}
