-- Never read by any query: per-restaurant language columns (screens keep the language per device) and a status index
-- (open-order lookups filter by table_id or restaurant_id first).
ALTER TABLE restaurants DROP COLUMN waiter_lang;
ALTER TABLE restaurants DROP COLUMN kitchen_lang;
DROP INDEX IF EXISTS idx_orders_status;
