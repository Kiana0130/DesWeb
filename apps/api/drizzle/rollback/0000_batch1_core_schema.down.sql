-- ============================================================================
-- Cahaya Maspul — Rollback Batch 1 (ONLY FOR DISPOSABLE / TEST DATABASES)
-- Drops all 11 Batch 1 tables in reverse foreign-key dependency order.
-- ============================================================================

DROP TRIGGER IF EXISTS "trg_audit_logs_append_only" ON "audit_logs";
DROP TRIGGER IF EXISTS "trg_price_histories_append_only" ON "price_histories";

DROP TABLE "audit_logs";
DROP TABLE "price_histories";
DROP TABLE "product_codes";
DROP TABLE "product_units";
DROP TABLE "stock_pools";
DROP TABLE "products";
DROP TABLE "categories";
DROP TABLE "refresh_tokens";
DROP TABLE "devices";
DROP TABLE "store_settings";
DROP TABLE "users";

DROP FUNCTION prevent_append_only_mutation();
