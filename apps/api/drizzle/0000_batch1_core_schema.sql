-- ============================================================================
-- Cahaya Maspul — Database Migration Batch 1 (Core Schema)
-- Acuan: docs/erd.md v1.3 & docs/business-rules.md v1.3
-- Cakupan: 11 tabel fondasi (tanpa tabel Batch 2, tanpa seed/demo/Owner)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint

-- Append-only guard function for price_histories & audit_logs
CREATE FUNCTION prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; UPDATE and DELETE operations are not permitted', TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint

-- 1. users
CREATE TABLE "users" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "username" varchar(64) NOT NULL,
  "full_name" varchar(120) NOT NULL,
  "password_hash" varchar(255) NOT NULL,
  "pin_hash" varchar(255),
  "role" varchar(16) NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "last_login_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "users_username_unique" UNIQUE("username"),
  CONSTRAINT "chk_users_username_lowercase" CHECK ("username" = LOWER("username") AND LENGTH(TRIM("username")) > 0),
  CONSTRAINT "chk_users_full_name_non_empty" CHECK (LENGTH(TRIM("full_name")) > 0),
  CONSTRAINT "chk_users_role" CHECK ("role" IN ('OWNER', 'CASHIER'))
);
--> statement-breakpoint
CREATE INDEX "idx_users_role_active" ON "users" USING btree ("role", "is_active");
--> statement-breakpoint

-- 2. store_settings (singleton)
CREATE TABLE "store_settings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "singleton_guard" boolean DEFAULT true NOT NULL,
  "store_name" varchar(120) NOT NULL,
  "address" text,
  "phone" varchar(32),
  "whatsapp" varchar(32),
  "opening_hours" varchar(120),
  "map_url" text,
  "map_embed_url" text,
  "receipt_header" text,
  "receipt_footer" text,
  "max_active_pos_devices" integer DEFAULT 5 NOT NULL,
  "price_override_policy_mode" varchar(32),
  "max_cashier_discount_pct" numeric(5, 2),
  "max_cashier_discount_amount" bigint,
  "timezone" varchar(64) DEFAULT 'Asia/Makassar' NOT NULL,
  "updated_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "store_settings_singleton_guard_unique" UNIQUE("singleton_guard"),
  CONSTRAINT "store_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_store_settings_singleton" CHECK ("singleton_guard" = true),
  CONSTRAINT "chk_store_settings_max_devices" CHECK ("max_active_pos_devices" >= 1),
  CONSTRAINT "chk_store_settings_discount_pct" CHECK ("max_cashier_discount_pct" IS NULL OR ("max_cashier_discount_pct" >= 0 AND "max_cashier_discount_pct" <= 100)),
  CONSTRAINT "chk_store_settings_discount_amount" CHECK ("max_cashier_discount_amount" IS NULL OR "max_cashier_discount_amount" >= 0)
);
--> statement-breakpoint

-- 3. devices
CREATE TABLE "devices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "device_identifier" uuid NOT NULL,
  "name" varchar(120) NOT NULL,
  "platform" varchar(16) DEFAULT 'ANDROID' NOT NULL,
  "os_version" varchar(32),
  "app_version" varchar(32),
  "status" varchar(16) DEFAULT 'PENDING' NOT NULL,
  "registered_by" uuid NOT NULL,
  "approved_by" uuid,
  "approved_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "last_seen_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "devices_device_identifier_unique" UNIQUE("device_identifier"),
  CONSTRAINT "devices_registered_by_users_id_fk" FOREIGN KEY ("registered_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "devices_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_devices_name_non_empty" CHECK (LENGTH(TRIM("name")) > 0),
  CONSTRAINT "chk_devices_platform" CHECK ("platform" IN ('ANDROID')),
  CONSTRAINT "chk_devices_status" CHECK ("status" IN ('PENDING', 'ACTIVE', 'REVOKED'))
);
--> statement-breakpoint
CREATE INDEX "idx_devices_active_partial" ON "devices" USING btree ("status") WHERE "status" = 'ACTIVE';
--> statement-breakpoint

-- 4. refresh_tokens
CREATE TABLE "refresh_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "device_id" uuid,
  "token_hash" char(64) NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  "replaced_by_token_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "refresh_tokens_token_hash_unique" UNIQUE("token_hash"),
  CONSTRAINT "refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "refresh_tokens_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "refresh_tokens_replaced_by_token_id_refresh_tokens_id_fk" FOREIGN KEY ("replaced_by_token_id") REFERENCES "public"."refresh_tokens"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "idx_refresh_tokens_user_device_active" ON "refresh_tokens" USING btree ("user_id", "device_id") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "idx_refresh_tokens_expires" ON "refresh_tokens" USING btree ("expires_at");
--> statement-breakpoint

-- 5. categories
CREATE TABLE "categories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(100) NOT NULL,
  "slug" varchar(100) NOT NULL,
  "description" text,
  "icon" varchar(64),
  "sort_order" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "categories_slug_unique" UNIQUE("slug"),
  CONSTRAINT "chk_categories_name_non_empty" CHECK (LENGTH(TRIM("name")) > 0)
);
--> statement-breakpoint
CREATE INDEX "idx_categories_active_sort" ON "categories" USING btree ("is_active", "sort_order");
--> statement-breakpoint

-- 6. products
CREATE TABLE "products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "sku" varchar(64),
  "name" varchar(160) NOT NULL,
  "slug" varchar(160) NOT NULL,
  "category_id" uuid NOT NULL,
  "description" text,
  "image_url" text,
  "stock_mode" varchar(16) DEFAULT 'SHARED' NOT NULL,
  "is_featured" boolean DEFAULT false NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "products_sku_unique" UNIQUE("sku"),
  CONSTRAINT "products_slug_unique" UNIQUE("slug"),
  CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "products_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "products_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_products_name_non_empty" CHECK (LENGTH(TRIM("name")) > 0),
  CONSTRAINT "chk_products_stock_mode" CHECK ("stock_mode" IN ('SHARED', 'SEPARATE'))
);
--> statement-breakpoint
CREATE INDEX "idx_products_category_active" ON "products" USING btree ("category_id", "is_active");
--> statement-breakpoint
CREATE INDEX "idx_products_featured" ON "products" USING btree ("is_featured") WHERE "is_active" = true;
--> statement-breakpoint
CREATE INDEX "idx_products_name_trgm" ON "products" USING gin ("name" gin_trgm_ops);
--> statement-breakpoint

-- 7. stock_pools
CREATE TABLE "stock_pools" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL,
  "name" varchar(100) NOT NULL,
  "base_unit" varchar(32) NOT NULL,
  "on_hand_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
  "reserved_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
  "min_stock_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
  "target_stock_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
  "avg_unit_cost" numeric(16, 4) DEFAULT '0' NOT NULL,
  "last_movement_seq" bigint DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "uq_stock_pools_product_name" UNIQUE("product_id", "name"),
  CONSTRAINT "uq_stock_pools_id_product" UNIQUE("id", "product_id"),
  CONSTRAINT "stock_pools_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_stock_pools_name_non_empty" CHECK (LENGTH(TRIM("name")) > 0),
  CONSTRAINT "chk_stock_pools_base_unit_non_empty" CHECK (LENGTH(TRIM("base_unit")) > 0),
  CONSTRAINT "chk_stock_pools_on_hand_non_negative" CHECK ("on_hand_qty" >= 0),
  CONSTRAINT "chk_stock_pools_reserved_bounds" CHECK ("reserved_qty" >= 0 AND "reserved_qty" <= "on_hand_qty"),
  CONSTRAINT "chk_stock_pools_min_non_negative" CHECK ("min_stock_qty" >= 0),
  CONSTRAINT "chk_stock_pools_target_gte_min" CHECK ("target_stock_qty" >= "min_stock_qty"),
  CONSTRAINT "chk_stock_pools_avg_cost_non_negative" CHECK ("avg_unit_cost" >= 0),
  CONSTRAINT "chk_stock_pools_last_seq_non_negative" CHECK ("last_movement_seq" >= 0)
);
--> statement-breakpoint
CREATE INDEX "idx_stock_pools_product" ON "stock_pools" USING btree ("product_id");
--> statement-breakpoint
CREATE INDEX "idx_stock_pools_low_stock" ON "stock_pools" USING btree (("on_hand_qty" - "reserved_qty"), "min_stock_qty") WHERE "is_active" = true;
--> statement-breakpoint

-- 8. product_units (with composite FK to stock_pools(id, product_id))
CREATE TABLE "product_units" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL,
  "stock_pool_id" uuid NOT NULL,
  "name" varchar(100) NOT NULL,
  "unit_symbol" varchar(32) NOT NULL,
  "deduction_qty" numeric(14, 3) NOT NULL,
  "sell_price" bigint NOT NULL,
  "original_price" bigint,
  "allow_fractional_qty" boolean DEFAULT false NOT NULL,
  "is_default_web_unit" boolean DEFAULT false NOT NULL,
  "is_web_visible" boolean DEFAULT true NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "uq_product_units_id_product_pool" UNIQUE("id", "product_id", "stock_pool_id"),
  CONSTRAINT "product_units_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "fk_product_units_stock_pool_product" FOREIGN KEY ("stock_pool_id", "product_id") REFERENCES "public"."stock_pools"("id", "product_id") ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT "chk_product_units_name_non_empty" CHECK (LENGTH(TRIM("name")) > 0),
  CONSTRAINT "chk_product_units_symbol_non_empty" CHECK (LENGTH(TRIM("unit_symbol")) > 0),
  CONSTRAINT "chk_product_units_deduction_positive" CHECK ("deduction_qty" > 0),
  CONSTRAINT "chk_product_units_sell_price_positive" CHECK ("sell_price" > 0),
  CONSTRAINT "chk_product_units_original_price" CHECK ("original_price" IS NULL OR "original_price" > "sell_price")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_product_units_default_web" ON "product_units" USING btree ("product_id") WHERE "is_default_web_unit" = true;
--> statement-breakpoint
CREATE INDEX "idx_product_units_product" ON "product_units" USING btree ("product_id", "is_active");
--> statement-breakpoint
CREATE INDEX "idx_product_units_pool" ON "product_units" USING btree ("stock_pool_id");
--> statement-breakpoint

-- 9. product_codes
CREATE TABLE "product_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_unit_id" uuid NOT NULL,
  "code" varchar(128) NOT NULL,
  "code_type" varchar(24) NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "product_codes_product_unit_id_product_units_id_fk" FOREIGN KEY ("product_unit_id") REFERENCES "public"."product_units"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "product_codes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_product_codes_trimmed_non_empty" CHECK ("code" = TRIM("code") AND LENGTH("code") > 0),
  CONSTRAINT "chk_product_codes_type" CHECK ("code_type" IN ('FACTORY_BARCODE', 'INTERNAL_QR'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_product_codes_active_code" ON "product_codes" USING btree ("code") WHERE "is_active" = true;
--> statement-breakpoint
CREATE INDEX "idx_product_codes_unit" ON "product_codes" USING btree ("product_unit_id");
--> statement-breakpoint

-- 10. price_histories (append-only)
CREATE TABLE "price_histories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_unit_id" uuid NOT NULL,
  "old_sell_price" bigint NOT NULL,
  "new_sell_price" bigint NOT NULL,
  "old_original_price" bigint,
  "new_original_price" bigint,
  "reason" text NOT NULL,
  "changed_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "price_histories_product_unit_id_product_units_id_fk" FOREIGN KEY ("product_unit_id") REFERENCES "public"."product_units"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "price_histories_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_price_histories_old_sell_positive" CHECK ("old_sell_price" > 0),
  CONSTRAINT "chk_price_histories_new_sell_positive" CHECK ("new_sell_price" > 0),
  CONSTRAINT "chk_price_histories_old_orig_positive" CHECK ("old_original_price" IS NULL OR "old_original_price" > 0),
  CONSTRAINT "chk_price_histories_new_orig_positive" CHECK ("new_original_price" IS NULL OR "new_original_price" > 0),
  CONSTRAINT "chk_price_histories_reason_non_empty" CHECK (LENGTH(TRIM("reason")) > 0)
);
--> statement-breakpoint
CREATE INDEX "idx_price_histories_unit_created" ON "price_histories" USING btree ("product_unit_id", "created_at" DESC);
--> statement-breakpoint
CREATE TRIGGER "trg_price_histories_append_only"
BEFORE UPDATE OR DELETE ON "price_histories"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
--> statement-breakpoint

-- 11. audit_logs (append-only)
CREATE TABLE "audit_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_id" uuid,
  "actor_role" varchar(32),
  "device_id" uuid,
  "action" varchar(64) NOT NULL,
  "entity_type" varchar(64) NOT NULL,
  "entity_id" uuid,
  "before_data" jsonb,
  "after_data" jsonb,
  "metadata" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "audit_logs_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_audit_logs_action_non_empty" CHECK (LENGTH(TRIM("action")) > 0),
  CONSTRAINT "chk_audit_logs_entity_type_non_empty" CHECK (LENGTH(TRIM("entity_type")) > 0)
);
--> statement-breakpoint
CREATE INDEX "idx_audit_logs_created" ON "audit_logs" USING btree ("created_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_audit_logs_entity" ON "audit_logs" USING btree ("entity_type", "entity_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_audit_logs_actor" ON "audit_logs" USING btree ("actor_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_audit_logs_action" ON "audit_logs" USING btree ("action", "created_at" DESC);
--> statement-breakpoint
CREATE TRIGGER "trg_audit_logs_append_only"
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
