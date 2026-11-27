-- Otter schema for Cloudflare D1 (SQLite). Money in paise, time as ISO UTC text.
-- Seed data is inserted by src/seed.js on first request (INSERT OR IGNORE, idempotent).

CREATE TABLE IF NOT EXISTS restaurants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  waiter_lang TEXT NOT NULL DEFAULT 'hi',
  kitchen_lang TEXT NOT NULL DEFAULT 'hi',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS dining_tables (
  id INTEGER PRIMARY KEY,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
  number INTEGER NOT NULL,
  UNIQUE (restaurant_id, number)
);

CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  is_veg INTEGER NOT NULL DEFAULT 1 CHECK (is_veg IN (0,1)),
  is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0,1))
);

CREATE TABLE IF NOT EXISTS menu_translations (
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (menu_item_id, lang)
);

-- The same alias may point to several items ('paneer'): that is how the parser detects ambiguity.
CREATE TABLE IF NOT EXISTS menu_aliases (
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  PRIMARY KEY (menu_item_id, alias)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
  table_id INTEGER NOT NULL REFERENCES dining_tables(id),
  client_order_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent','preparing','ready','served','paid','cancelled')),
  source TEXT NOT NULL DEFAULT 'voice' CHECK (source IN ('voice','typed','demo')),
  created_by TEXT,
  sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ready_at TEXT,
  paid_at TEXT
);
-- At most one open order per table.
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_one_open_per_table
  ON orders(table_id) WHERE status NOT IN ('paid','cancelled');
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  modifiers TEXT NOT NULL DEFAULT '[]',
  price_paise INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  changed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

-- Every write is an event. client_change_id makes confirm and change requests idempotent.
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  client_change_id TEXT UNIQUE,
  type TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  actor TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id);
