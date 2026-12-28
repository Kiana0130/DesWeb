-- Cahaya Maspul — Rollback Batch 2 ONLY (for disposable/test databases)
-- Preserves all 11 Batch 1 tables intact.

DROP TABLE IF EXISTS "idempotency_records" CASCADE;
DROP TABLE IF EXISTS "payments" CASCADE;
DROP TABLE IF EXISTS "web_order_items" CASCADE;
DROP TABLE IF EXISTS "web_orders" CASCADE;
DROP TABLE IF EXISTS "sale_return_items" CASCADE;
DROP TABLE IF EXISTS "sale_returns" CASCADE;
DROP TABLE IF EXISTS "sale_items" CASCADE;
DROP TABLE IF EXISTS "sales" CASCADE;
DROP TABLE IF EXISTS "purchase_items" CASCADE;
DROP TABLE IF EXISTS "purchases" CASCADE;
DROP TABLE IF EXISTS "package_breaks" CASCADE;
DROP TABLE IF EXISTS "stock_movements" CASCADE;

DROP FUNCTION IF EXISTS prevent_invalid_payment_mutation();
DROP FUNCTION IF EXISTS prevent_sales_delete();

ALTER TABLE "store_settings" ALTER COLUMN "price_override_policy_mode" DROP DEFAULT;
ALTER TABLE "store_settings" ALTER COLUMN "max_cashier_discount_pct" DROP DEFAULT;
