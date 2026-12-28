-- Cahaya Maspul — Database Migration Batch 2 (Operations, Inventory Ledger, Sales, Web Orders, Payments, Idempotency)
-- Target DBMS: PostgreSQL 16+
-- Reference: docs/erd.md v1.4, docs/business-rules.md v1.4
-- Tables (12):
--   stock_movements, package_breaks, purchases, purchase_items,
--   sales, sale_items, sale_returns, sale_return_items,
--   web_orders, web_order_items, payments, idempotency_records
-- Does NOT modify historical Batch 1 migration.

-- Helper trigger: protect completed/cancelled payments from unauthorized mutation or deletion
CREATE OR REPLACE FUNCTION prevent_invalid_payment_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Table payments is append-only / immutable (DELETE not permitted)'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Payment row with status % is immutable and cannot be updated', OLD.status
      USING ERRCODE = '55000';
  END IF;

  IF NEW.direction IS DISTINCT FROM OLD.direction
     OR NEW.method IS DISTINCT FROM OLD.method
     OR NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.sale_id IS DISTINCT FROM OLD.sale_id
     OR NEW.web_order_id IS DISTINCT FROM OLD.web_order_id
     OR NEW.sale_return_id IS DISTINCT FROM OLD.sale_return_id THEN
    RAISE EXCEPTION 'Core financial columns on payments cannot be altered'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint

-- Helper trigger: prevent deleting historical sales rows
CREATE OR REPLACE FUNCTION prevent_sales_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Completed sales records cannot be deleted; use sale_returns for reversals/returns'
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint

-- Safe non-destructive initialization of OPEN-02 and OPEN-03 policy defaults on store_settings
ALTER TABLE "store_settings" ALTER COLUMN "price_override_policy_mode" SET DEFAULT 'OWNER_PIN';
--> statement-breakpoint
ALTER TABLE "store_settings" ALTER COLUMN "max_cashier_discount_pct" SET DEFAULT 5.00;
--> statement-breakpoint
UPDATE "store_settings"
SET
  "price_override_policy_mode" = COALESCE("price_override_policy_mode", 'OWNER_PIN'),
  "max_cashier_discount_pct" = COALESCE("max_cashier_discount_pct", 5.00)
WHERE "price_override_policy_mode" IS NULL
   OR "max_cashier_discount_pct" IS NULL;
--> statement-breakpoint

-- 1. stock_movements (append-only ledger)
CREATE TABLE "stock_movements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "stock_pool_id" uuid NOT NULL,
  "pool_seq" bigint NOT NULL,
  "movement_type" varchar(32) NOT NULL,
  "qty_delta" numeric(14, 3) NOT NULL,
  "reserved_delta" numeric(14, 3) DEFAULT '0' NOT NULL,
  "on_hand_before" numeric(14, 3) NOT NULL,
  "on_hand_after" numeric(14, 3) NOT NULL,
  "reserved_before" numeric(14, 3) NOT NULL,
  "reserved_after" numeric(14, 3) NOT NULL,
  "unit_cost_snapshot" numeric(16, 4) DEFAULT '0' NOT NULL,
  "avg_cost_before" numeric(16, 4) NOT NULL,
  "avg_cost_after" numeric(16, 4) NOT NULL,
  "reference_type" varchar(32) NOT NULL,
  "reference_id" uuid NOT NULL,
  "reason" text,
  "actor_id" uuid,
  "device_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "uq_stock_movements_pool_seq" UNIQUE("stock_pool_id", "pool_seq"),
  CONSTRAINT "stock_movements_stock_pool_id_stock_pools_id_fk" FOREIGN KEY ("stock_pool_id") REFERENCES "public"."stock_pools"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "stock_movements_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "stock_movements_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_stock_movements_pool_seq_positive" CHECK ("pool_seq" >= 1),
  CONSTRAINT "chk_stock_movements_type" CHECK ("movement_type" IN ('OPENING_BALANCE', 'PURCHASE_IN', 'SALE_OUT', 'SALE_RETURN_IN', 'PACKAGE_BREAK_OUT', 'PACKAGE_BREAK_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'WEB_ORDER_RESERVE', 'WEB_ORDER_RELEASE', 'WEB_ORDER_FULFILL')),
  CONSTRAINT "chk_stock_movements_ref_type" CHECK ("reference_type" IN ('OPENING', 'PURCHASE', 'SALE', 'SALE_RETURN', 'PACKAGE_BREAK', 'ADJUSTMENT', 'WEB_ORDER')),
  CONSTRAINT "chk_stock_movements_on_hand_math" CHECK ("on_hand_before" >= 0 AND "on_hand_after" = "on_hand_before" + "qty_delta" AND "on_hand_after" >= 0),
  CONSTRAINT "chk_stock_movements_reserved_math" CHECK ("reserved_before" >= 0 AND "reserved_after" = "reserved_before" + "reserved_delta" AND "reserved_after" >= 0 AND "reserved_after" <= "on_hand_after"),
  CONSTRAINT "chk_stock_movements_costs_non_negative" CHECK ("unit_cost_snapshot" >= 0 AND "avg_cost_before" >= 0 AND "avg_cost_after" >= 0)
);
--> statement-breakpoint
CREATE INDEX "idx_stock_movements_pool_seq" ON "stock_movements" USING btree ("stock_pool_id", "pool_seq" DESC);
--> statement-breakpoint
CREATE INDEX "idx_stock_movements_pool_time" ON "stock_movements" USING btree ("stock_pool_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_stock_movements_ref" ON "stock_movements" USING btree ("reference_type", "reference_id");
--> statement-breakpoint
CREATE TRIGGER "trg_stock_movements_append_only"
BEFORE UPDATE OR DELETE ON "stock_movements"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
--> statement-breakpoint

-- 2. package_breaks (composite FKs enforce both pools belong to the same product)
CREATE TABLE "package_breaks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL,
  "source_pool_id" uuid NOT NULL,
  "target_pool_id" uuid NOT NULL,
  "source_qty_deducted" numeric(14, 3) NOT NULL,
  "conversion_factor" numeric(14, 3) NOT NULL,
  "target_qty_added" numeric(14, 3) NOT NULL,
  "transferred_unit_cost" numeric(16, 4) NOT NULL,
  "note" text,
  "actor_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "package_breaks_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "fk_package_breaks_source_pool_product" FOREIGN KEY ("source_pool_id", "product_id") REFERENCES "public"."stock_pools"("id", "product_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "fk_package_breaks_target_pool_product" FOREIGN KEY ("target_pool_id", "product_id") REFERENCES "public"."stock_pools"("id", "product_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "package_breaks_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_package_breaks_distinct_pools" CHECK ("source_pool_id" <> "target_pool_id"),
  CONSTRAINT "chk_package_breaks_qty_conversion" CHECK ("source_qty_deducted" > 0 AND "conversion_factor" > 0 AND "target_qty_added" = ROUND("source_qty_deducted" * "conversion_factor", 3)),
  CONSTRAINT "chk_package_breaks_cost_non_negative" CHECK ("transferred_unit_cost" >= 0)
);
--> statement-breakpoint
CREATE INDEX "idx_package_breaks_product_time" ON "package_breaks" USING btree ("product_id", "created_at" DESC);
--> statement-breakpoint

-- 3. purchases
CREATE TABLE "purchases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "purchase_number" varchar(48) NOT NULL,
  "supplier_name" varchar(160) NOT NULL,
  "status" varchar(16) DEFAULT 'DRAFT' NOT NULL,
  "total_cost" bigint DEFAULT 0 NOT NULL,
  "note" text,
  "received_at" timestamp with time zone,
  "created_by" uuid NOT NULL,
  "received_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "purchases_purchase_number_unique" UNIQUE("purchase_number"),
  CONSTRAINT "purchases_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "purchases_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_purchases_supplier_non_empty" CHECK (LENGTH(TRIM("supplier_name")) > 0),
  CONSTRAINT "chk_purchases_status" CHECK ("status" IN ('DRAFT', 'RECEIVED', 'CANCELLED')),
  CONSTRAINT "chk_purchases_total_cost_non_negative" CHECK ("total_cost" >= 0),
  CONSTRAINT "chk_purchases_received_fields" CHECK (("status" = 'RECEIVED' AND "received_at" IS NOT NULL AND "received_by" IS NOT NULL) OR ("status" <> 'RECEIVED' AND "received_at" IS NULL AND "received_by" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "idx_purchases_status_created" ON "purchases" USING btree ("status", "created_at" DESC);
--> statement-breakpoint

-- 4. purchase_items (composite FK to stock_pools + optional full composite FK to product_units)
CREATE TABLE "purchase_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "purchase_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  "stock_pool_id" uuid NOT NULL,
  "product_unit_id" uuid,
  "purchase_unit_label" varchar(64) NOT NULL,
  "qty_received" numeric(14, 3) NOT NULL,
  "base_qty_added" numeric(14, 3) NOT NULL,
  "line_total_cost" bigint NOT NULL,
  "unit_cost_per_base" numeric(16, 4) NOT NULL,
  CONSTRAINT "purchase_items_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "purchase_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "fk_purchase_items_stock_pool_product" FOREIGN KEY ("stock_pool_id", "product_id") REFERENCES "public"."stock_pools"("id", "product_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "fk_purchase_items_product_unit_full" FOREIGN KEY ("product_unit_id", "product_id", "stock_pool_id") REFERENCES "public"."product_units"("id", "product_id", "stock_pool_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "chk_purchase_items_label_non_empty" CHECK (LENGTH(TRIM("purchase_unit_label")) > 0),
  CONSTRAINT "chk_purchase_items_qty_positive" CHECK ("qty_received" > 0 AND "base_qty_added" > 0),
  CONSTRAINT "chk_purchase_items_cost_non_negative" CHECK ("line_total_cost" >= 0 AND "unit_cost_per_base" >= 0)
);
--> statement-breakpoint
CREATE INDEX "idx_purchase_items_purchase" ON "purchase_items" USING btree ("purchase_id");
--> statement-breakpoint
CREATE INDEX "idx_purchase_items_pool" ON "purchase_items" USING btree ("stock_pool_id");
--> statement-breakpoint

-- 5. sales (POS — always starts paid, never deleted)
CREATE TABLE "sales" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "receipt_number" varchar(48) NOT NULL,
  "cashier_id" uuid NOT NULL,
  "device_id" uuid NOT NULL,
  "status" varchar(24) DEFAULT 'COMPLETED' NOT NULL,
  "payment_status" varchar(24) DEFAULT 'paid' NOT NULL,
  "subtotal_amount" bigint NOT NULL,
  "discount_override_total" bigint DEFAULT 0 NOT NULL,
  "total_amount" bigint NOT NULL,
  "total_cost_amount" bigint NOT NULL,
  "gross_profit_estimate" bigint NOT NULL,
  "note" text,
  "completed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "sales_receipt_number_unique" UNIQUE("receipt_number"),
  CONSTRAINT "sales_cashier_id_users_id_fk" FOREIGN KEY ("cashier_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "sales_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_sales_status" CHECK ("status" IN ('COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED', 'REVERSED')),
  CONSTRAINT "chk_sales_payment_status" CHECK ("payment_status" IN ('paid', 'partially_refunded', 'refunded')),
  CONSTRAINT "chk_sales_amounts" CHECK ("subtotal_amount" > 0 AND "total_amount" > 0 AND "total_cost_amount" >= 0 AND "gross_profit_estimate" = "total_amount" - "total_cost_amount")
);
--> statement-breakpoint
CREATE INDEX "idx_sales_completed_at" ON "sales" USING btree ("completed_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_sales_cashier_time" ON "sales" USING btree ("cashier_id", "completed_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_sales_device_time" ON "sales" USING btree ("device_id", "completed_at" DESC);
--> statement-breakpoint
CREATE TRIGGER "trg_sales_no_delete"
BEFORE DELETE ON "sales"
FOR EACH ROW EXECUTE FUNCTION prevent_sales_delete();
--> statement-breakpoint

-- 6. sale_items (composite FK to product_units + anchor uq_sale_items_id_sale)
CREATE TABLE "sale_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "sale_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  "product_unit_id" uuid NOT NULL,
  "stock_pool_id" uuid NOT NULL,
  "product_name_snapshot" varchar(160) NOT NULL,
  "unit_name_snapshot" varchar(100) NOT NULL,
  "code_scanned_snapshot" varchar(128),
  "qty" numeric(14, 3) NOT NULL,
  "deduction_qty_snapshot" numeric(14, 3) NOT NULL,
  "base_qty_deducted" numeric(14, 3) NOT NULL,
  "default_unit_price" bigint NOT NULL,
  "final_unit_price" bigint NOT NULL,
  "is_price_overridden" boolean DEFAULT false NOT NULL,
  "override_reason" text,
  "override_approved_by" uuid,
  "override_approved_at" timestamp with time zone,
  "override_approval_method" varchar(32),
  "avg_unit_cost_snapshot" numeric(16, 4) NOT NULL,
  "line_cost_total" bigint NOT NULL,
  "line_subtotal" bigint NOT NULL,
  CONSTRAINT "uq_sale_items_id_sale" UNIQUE("id", "sale_id"),
  CONSTRAINT "sale_items_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "sale_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "fk_sale_items_product_unit_full" FOREIGN KEY ("product_unit_id", "product_id", "stock_pool_id") REFERENCES "public"."product_units"("id", "product_id", "stock_pool_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "sale_items_override_approved_by_users_id_fk" FOREIGN KEY ("override_approved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_sale_items_qty_positive" CHECK ("qty" > 0 AND "deduction_qty_snapshot" > 0 AND "base_qty_deducted" > 0),
  CONSTRAINT "chk_sale_items_prices_positive" CHECK ("default_unit_price" > 0 AND "final_unit_price" > 0 AND "line_subtotal" > 0),
  CONSTRAINT "chk_sale_items_costs_non_negative" CHECK ("avg_unit_cost_snapshot" >= 0 AND "line_cost_total" >= 0),
  CONSTRAINT "chk_sale_items_override_reason" CHECK (NOT "is_price_overridden" OR LENGTH(TRIM(COALESCE("override_reason", ''))) > 0),
  CONSTRAINT "chk_sale_items_approval_method" CHECK ("override_approval_method" IS NULL OR "override_approval_method" IN ('OWNER_PIN'))
);
--> statement-breakpoint
CREATE INDEX "idx_sale_items_sale" ON "sale_items" USING btree ("sale_id");
--> statement-breakpoint
CREATE INDEX "idx_sale_items_product" ON "sale_items" USING btree ("product_id", "product_unit_id");
--> statement-breakpoint

-- 7. sale_returns (anchor uq_sale_returns_id_sale)
CREATE TABLE "sale_returns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "return_number" varchar(48) NOT NULL,
  "sale_id" uuid NOT NULL,
  "return_type" varchar(24) NOT NULL,
  "reason" text NOT NULL,
  "total_refund_amount" bigint NOT NULL,
  "restock_items" boolean DEFAULT true NOT NULL,
  "requested_by" uuid,
  "authorized_by" uuid NOT NULL,
  "authorized_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "sale_returns_return_number_unique" UNIQUE("return_number"),
  CONSTRAINT "uq_sale_returns_id_sale" UNIQUE("id", "sale_id"),
  CONSTRAINT "sale_returns_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "sale_returns_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "sale_returns_authorized_by_users_id_fk" FOREIGN KEY ("authorized_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_sale_returns_type" CHECK ("return_type" IN ('PARTIAL_RETURN', 'FULL_RETURN', 'REVERSAL')),
  CONSTRAINT "chk_sale_returns_reason_non_empty" CHECK (LENGTH(TRIM("reason")) > 0),
  CONSTRAINT "chk_sale_returns_refund_non_negative" CHECK ("total_refund_amount" >= 0)
);
--> statement-breakpoint
CREATE INDEX "idx_sale_returns_sale" ON "sale_returns" USING btree ("sale_id", "created_at" DESC);
--> statement-breakpoint

-- 8. sale_return_items (composite FKs enforce item and return belong to the same sale)
CREATE TABLE "sale_return_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "sale_return_id" uuid NOT NULL,
  "sale_id" uuid NOT NULL,
  "sale_item_id" uuid NOT NULL,
  "qty_returned" numeric(14, 3) NOT NULL,
  "base_qty_restocked" numeric(14, 3) NOT NULL,
  "refund_line_amount" bigint NOT NULL,
  "restock_condition" varchar(24) NOT NULL,
  CONSTRAINT "fk_sale_return_items_return_sale" FOREIGN KEY ("sale_return_id", "sale_id") REFERENCES "public"."sale_returns"("id", "sale_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "fk_sale_return_items_item_sale" FOREIGN KEY ("sale_item_id", "sale_id") REFERENCES "public"."sale_items"("id", "sale_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "chk_sale_return_items_qty" CHECK ("qty_returned" > 0 AND "base_qty_restocked" >= 0 AND "refund_line_amount" >= 0),
  CONSTRAINT "chk_sale_return_items_condition" CHECK ("restock_condition" IN ('GOOD_RESTOCK', 'DAMAGED_NO_RESTOCK')),
  CONSTRAINT "chk_sale_return_items_restock_alignment" CHECK (("restock_condition" = 'GOOD_RESTOCK' AND "base_qty_restocked" > 0) OR ("restock_condition" = 'DAMAGED_NO_RESTOCK' AND "base_qty_restocked" = 0))
);
--> statement-breakpoint
CREATE INDEX "idx_sale_return_items_return" ON "sale_return_items" USING btree ("sale_return_id");
--> statement-breakpoint
CREATE INDEX "idx_sale_return_items_sale_item" ON "sale_return_items" USING btree ("sale_item_id");
--> statement-breakpoint

-- 9. web_orders (cost snapshot NULL until order_status = 'selesai')
CREATE TABLE "web_orders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "order_number" varchar(48) NOT NULL,
  "customer_name" varchar(120) NOT NULL,
  "customer_phone" varchar(32) NOT NULL,
  "pickup_time_note" varchar(120),
  "customer_note" text,
  "order_status" varchar(24) DEFAULT 'baru' NOT NULL,
  "payment_status" varchar(24) DEFAULT 'unpaid' NOT NULL,
  "subtotal_amount" bigint NOT NULL,
  "total_amount" bigint NOT NULL,
  "total_cost_amount" bigint,
  "gross_profit_estimate" bigint,
  "stock_reserved" boolean DEFAULT false NOT NULL,
  "processed_by" uuid,
  "processed_at" timestamp with time zone,
  "completed_by" uuid,
  "completed_at" timestamp with time zone,
  "cancelled_by" uuid,
  "cancelled_at" timestamp with time zone,
  "cancellation_reason" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "web_orders_order_number_unique" UNIQUE("order_number"),
  CONSTRAINT "web_orders_processed_by_users_id_fk" FOREIGN KEY ("processed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "web_orders_completed_by_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "web_orders_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_web_orders_customer_non_empty" CHECK (LENGTH(TRIM("customer_name")) > 0 AND LENGTH(TRIM("customer_phone")) > 0),
  CONSTRAINT "chk_web_orders_status" CHECK ("order_status" IN ('baru', 'diproses', 'siap_diambil', 'selesai', 'dibatalkan')),
  CONSTRAINT "chk_web_orders_payment_status" CHECK ("payment_status" IN ('unpaid', 'partially_paid', 'paid', 'partially_refunded', 'refunded')),
  CONSTRAINT "chk_web_orders_amounts" CHECK ("subtotal_amount" > 0 AND "total_amount" > 0),
  CONSTRAINT "chk_web_orders_cost_snapshot_on_complete" CHECK (("order_status" = 'selesai' AND "total_cost_amount" IS NOT NULL AND "total_cost_amount" >= 0 AND "gross_profit_estimate" IS NOT NULL AND "gross_profit_estimate" = "total_amount" - "total_cost_amount") OR ("order_status" <> 'selesai' AND "total_cost_amount" IS NULL AND "gross_profit_estimate" IS NULL)),
  CONSTRAINT "chk_web_orders_reservation_state" CHECK (("stock_reserved" = true AND "order_status" IN ('diproses', 'siap_diambil')) OR ("stock_reserved" = false AND "order_status" IN ('baru', 'selesai', 'dibatalkan')))
);
--> statement-breakpoint
CREATE INDEX "idx_web_orders_status_created" ON "web_orders" USING btree ("order_status", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_web_orders_payment_status" ON "web_orders" USING btree ("payment_status", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_web_orders_active_reserved" ON "web_orders" USING btree ("order_status") WHERE "stock_reserved" = true;
--> statement-breakpoint
CREATE INDEX "idx_web_orders_phone" ON "web_orders" USING btree ("customer_phone");
--> statement-breakpoint

-- 10. web_order_items (composite FK to product_units + nullable cost snapshot)
CREATE TABLE "web_order_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "web_order_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  "product_unit_id" uuid NOT NULL,
  "stock_pool_id" uuid NOT NULL,
  "product_name_snapshot" varchar(160) NOT NULL,
  "unit_name_snapshot" varchar(100) NOT NULL,
  "qty" numeric(14, 3) NOT NULL,
  "deduction_qty_snapshot" numeric(14, 3) NOT NULL,
  "base_qty_required" numeric(14, 3) NOT NULL,
  "unit_price_snapshot" bigint NOT NULL,
  "line_subtotal" bigint NOT NULL,
  "avg_unit_cost_snapshot" numeric(16, 4),
  "line_cost_total" bigint,
  CONSTRAINT "web_order_items_web_order_id_web_orders_id_fk" FOREIGN KEY ("web_order_id") REFERENCES "public"."web_orders"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "web_order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "fk_web_order_items_product_unit_full" FOREIGN KEY ("product_unit_id", "product_id", "stock_pool_id") REFERENCES "public"."product_units"("id", "product_id", "stock_pool_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "chk_web_order_items_qty_positive" CHECK ("qty" > 0 AND "deduction_qty_snapshot" > 0 AND "base_qty_required" > 0),
  CONSTRAINT "chk_web_order_items_price_positive" CHECK ("unit_price_snapshot" > 0 AND "line_subtotal" > 0),
  CONSTRAINT "chk_web_order_items_cost_pair" CHECK (("avg_unit_cost_snapshot" IS NULL AND "line_cost_total" IS NULL) OR ("avg_unit_cost_snapshot" IS NOT NULL AND "avg_unit_cost_snapshot" >= 0 AND "line_cost_total" IS NOT NULL AND "line_cost_total" >= 0))
);
--> statement-breakpoint
CREATE INDEX "idx_web_order_items_order" ON "web_order_items" USING btree ("web_order_id");
--> statement-breakpoint
CREATE INDEX "idx_web_order_items_pool" ON "web_order_items" USING btree ("stock_pool_id");
--> statement-breakpoint

-- 11. payments (single cash-flow ledger)
CREATE TABLE "payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "sale_id" uuid,
  "web_order_id" uuid,
  "sale_return_id" uuid,
  "direction" varchar(8) NOT NULL,
  "method" varchar(24) NOT NULL,
  "status" varchar(16) NOT NULL,
  "amount" bigint NOT NULL,
  "tendered_amount" bigint,
  "change_amount" bigint DEFAULT 0 NOT NULL,
  "external_reference" varchar(128),
  "note" text,
  "recorded_by" uuid NOT NULL,
  "verified_by" uuid,
  "paid_at" timestamp with time zone,
  "cancelled_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "payments_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "payments_web_order_id_web_orders_id_fk" FOREIGN KEY ("web_order_id") REFERENCES "public"."web_orders"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "payments_sale_return_id_sale_returns_id_fk" FOREIGN KEY ("sale_return_id") REFERENCES "public"."sale_returns"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "payments_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "payments_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_payments_direction" CHECK ("direction" IN ('IN', 'OUT')),
  CONSTRAINT "chk_payments_method" CHECK ("method" IN ('CASH', 'BANK_TRANSFER', 'QRIS_MANUAL')),
  CONSTRAINT "chk_payments_status" CHECK ("status" IN ('PENDING', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT "chk_payments_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "chk_payments_single_owner" CHECK (("sale_id" IS NOT NULL)::int + ("web_order_id" IS NOT NULL)::int + ("sale_return_id" IS NOT NULL)::int = 1),
  CONSTRAINT "chk_payments_direction_owner" CHECK (("direction" = 'IN' AND ("sale_id" IS NOT NULL OR "web_order_id" IS NOT NULL)) OR ("direction" = 'OUT' AND ("sale_return_id" IS NOT NULL OR "web_order_id" IS NOT NULL))),
  CONSTRAINT "chk_payments_cash_tender_change" CHECK (("method" = 'CASH' AND "direction" = 'IN' AND "tendered_amount" IS NOT NULL AND "tendered_amount" >= "amount" AND "change_amount" = "tendered_amount" - "amount") OR (NOT ("method" = 'CASH' AND "direction" = 'IN') AND "tendered_amount" IS NULL AND "change_amount" = 0)),
  CONSTRAINT "chk_payments_status_timestamps" CHECK (("status" = 'COMPLETED' AND "paid_at" IS NOT NULL AND "cancelled_at" IS NULL) OR ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL AND "paid_at" IS NULL) OR ("status" = 'PENDING' AND "paid_at" IS NULL AND "cancelled_at" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "idx_payments_sale" ON "payments" USING btree ("sale_id");
--> statement-breakpoint
CREATE INDEX "idx_payments_web_order" ON "payments" USING btree ("web_order_id");
--> statement-breakpoint
CREATE INDEX "idx_payments_sale_return" ON "payments" USING btree ("sale_return_id");
--> statement-breakpoint
CREATE INDEX "idx_payments_ledger_time" ON "payments" USING btree ("status", "direction", "method", "paid_at" DESC);
--> statement-breakpoint
CREATE TRIGGER "trg_payments_immutable"
BEFORE UPDATE OR DELETE ON "payments"
FOR EACH ROW EXECUTE FUNCTION prevent_invalid_payment_mutation();
--> statement-breakpoint

-- 12. idempotency_records (single source of truth for two-phase idempotency)
CREATE TABLE "idempotency_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "scope" varchar(100) NOT NULL,
  "actor_scope" varchar(128) NOT NULL,
  "idempotency_key" varchar(64) NOT NULL,
  "request_hash" char(64) NOT NULL,
  "status" varchar(16) NOT NULL,
  "response_status_code" integer,
  "response_body" jsonb,
  "resource_type" varchar(32),
  "resource_id" uuid,
  "locked_until" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT "uq_idempotency_scope_actor_key" UNIQUE("scope", "actor_scope", "idempotency_key"),
  CONSTRAINT "chk_idempotency_status" CHECK ("status" IN ('PROCESSING', 'COMPLETED')),
  CONSTRAINT "chk_idempotency_resource_type" CHECK ("resource_type" IS NULL OR "resource_type" IN ('SALE', 'SALE_RETURN', 'WEB_ORDER', 'STOCK_OPENING', 'STOCK_ADJUSTMENT', 'PACKAGE_BREAK', 'PURCHASE', 'PAYMENT')),
  CONSTRAINT "chk_idempotency_completed_fields" CHECK (("status" = 'COMPLETED' AND "response_status_code" IS NOT NULL AND "response_body" IS NOT NULL AND "resource_type" IS NOT NULL AND "resource_id" IS NOT NULL) OR ("status" = 'PROCESSING'))
);
--> statement-breakpoint
CREATE INDEX "idx_idempotency_expires" ON "idempotency_records" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "idx_idempotency_processing_lease" ON "idempotency_records" USING btree ("locked_until") WHERE "status" = 'PROCESSING';
