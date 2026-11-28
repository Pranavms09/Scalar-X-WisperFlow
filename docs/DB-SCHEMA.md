# Otter · Database schema

Engine: Cloudflare D1 (SQLite). DDL: `migrations/0001_init.sql` (source of truth; this file explains it). Seed: `src/seed.js`, inserted on the first API request with fixed ids and `INSERT OR IGNORE`, so concurrent first requests cannot duplicate rows.

## 1. Conventions

- Money in paise (₹220 = `22000`); no floats; no GST.
- Time: ISO UTC text (`strftime('%Y-%m-%dT%H:%M:%fZ','now')` or JS `toISOString()`).
- JSON columns are small text arrays/objects (`modifiers`, `payload`).
- snake_case names. D1 enforces foreign keys.
- Every write is one D1 `batch` (a transaction).

## 2. Tables

| Table | Key columns | Notes |
|---|---|---|
| `restaurants` | `id`, `name` | One row (`id = 1`, Sardarji Da Dhaba) in the prototype |
| `dining_tables` | `id`, `restaurant_id`, `number` | Unique `(restaurant_id, number)`; tables 1 to 12 |
| `menu_items` | `id`, `name`, `category`, `price_paise`, `is_veg`, `is_available` | 25 dishes |
| `menu_translations` | `(menu_item_id, lang)`, `name` | Hindi names seeded |
| `menu_aliases` | `(menu_item_id, alias)` | Same alias on several items = ambiguous on purpose |
| `orders` | `id`, `table_id`, `client_order_id` (unique), `status`, `source`, `created_by`, `sent_at`, `updated_at`, `ready_at`, `paid_at` | Partial unique index: one open order per table |
| `order_items` | `order_id`, `menu_item_id`, `quantity` (1 to 50), `modifiers`, `price_paise` (snapshot), `status` (`active`/`cancelled`), `changed_at` | Removed lines kept as cancelled |
| `order_events` | `order_id`, `client_change_id` (unique), `type`, `payload`, `actor` | Audit log and idempotency key |

Migration `0002` dropped the unused `waiter_lang`, `kitchen_lang` and `idx_orders_status`.

Appends and changes are guarded on the order status read first (`orders.updated_at` stamp, `FRESH` in `src/orders.js`): a write racing with payment changes nothing and returns 409. `set_qty` sets the dish's total: the first active line gets the quantity, later lines of that dish are cancelled.

`created_by` and `actor` hold the signed-in email (or Firebase uid, or `demo`).

Indexes: `idx_orders_one_open_per_table` on `orders(table_id) WHERE status NOT IN ('paid','cancelled')`, `idx_order_items_order`, `idx_order_events_order`.

```mermaid
erDiagram
  restaurants ||--o{ dining_tables : has
  restaurants ||--o{ menu_items : has
  menu_items ||--o{ menu_translations : named_in
  menu_items ||--o{ menu_aliases : spoken_as
  dining_tables ||--o{ orders : seats
  orders ||--o{ order_items : contains
  orders ||--o{ order_events : logs
```

## 3. State machines

Order: `sent → preparing → ready → served → paid`; any open state `→ cancelled`; any open state `→ paid` (billing). `preparing` may be skipped. Appending items to a `ready` or `served` order moves it back to `sent`. Status updates are guarded (`WHERE id = ? AND status = <old>`); a lost race returns HTTP 409 and logs no event.

Item: `active → cancelled`. Quantity or modifier changes set `changed_at`; the kitchen shows CHANGED until the cook taps Start or Ready (which clears `changed_at`).

Allowed modifiers (validated in code): `LESS_SPICY, EXTRA_SPICY, NO_ONION, NO_GARLIC, JAIN, HALF_PLATE, LESS_SUGAR, NO_SUGAR, TAKEAWAY`.

Event types: `created`, `items_added`, `changed`, `status`, `paid`.

## 4. Seed (Sardarji Da Dhaba)

25 dishes with ids, prices and aliases in `src/seed.js`: paneer (1 to 3), dal (4 to 6), mains (7 to 9), non-veg (10 to 12), biryani (13, 14), breads (15 to 19), rice (20, 21), soups (22, 23), drinks (24, 25). Bare words `paneer, dal, chicken, biryani, naan, rice, soup, tikka masala` map to several dishes and trigger a choice. Bare `roti` maps only to Tandoori Roti; "butter roti" is a longer alias for Butter Roti. Prices are demo numbers.

Demo service: when `orders` is empty, `demoOrderStatements` adds 8 orders (tables 2, 3, 4, 6, 7, 9, 11, 12) in every status, with a CHANGED and a cancelled line. Each order's items are guarded by its `demo-seed-<table>` event, so reruns add nothing.

## 5. Useful queries

Open order for a table:
```sql
SELECT o.* FROM orders o JOIN dining_tables t ON t.id = o.table_id
WHERE t.number = ? AND o.status NOT IN ('paid','cancelled');
```
Bill total:
```sql
SELECT COALESCE(SUM(quantity * price_paise), 0) FROM order_items WHERE order_id = ? AND status = 'active';
```
Average seconds sent to ready:
```sql
SELECT AVG((julianday(ready_at) - julianday(sent_at)) * 86400) FROM orders WHERE ready_at IS NOT NULL;
```

## 6. Migrations

- Add a new numbered file in `migrations/`; never edit an applied one.
- Local: `npx wrangler d1 migrations apply DB --local` (Docker does this on start). Remote: `npm run deploy` applies them first.
- Reset local data: `docker compose down -v`, or delete `.wrangler/state`.

## 7. Future

Round 3: `utterance_log` (transcript, engine, confidence, `was_edited`) for per-language accuracy, deleted after 90 days and switchable off; `restaurant_users` mapping Firebase uid to restaurant and role; `restaurant_id` scoping on every query; payments and invoices.
