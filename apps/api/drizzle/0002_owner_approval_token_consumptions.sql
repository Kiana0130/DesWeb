-- Cahaya Maspul — Migration 0002: Persistent Single-Use Owner Approval Token Consumption
-- Target DBMS: PostgreSQL 16+
-- Replaces in-memory JTI consumption tracking with atomic PostgreSQL persistence.
-- Stores ONLY JTI + contextual foreign keys + target price + timestamps (zero PIN/secret data).

CREATE TABLE "owner_approval_token_consumptions" (
  "jti" uuid PRIMARY KEY NOT NULL,
  "approver_id" uuid NOT NULL,
  "cashier_id" uuid NOT NULL,
  "device_id" uuid NOT NULL,
  "product_unit_id" uuid NOT NULL,
  "final_unit_price" bigint NOT NULL,
  "sale_id" uuid,
  "consumed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT "owner_approval_token_consumptions_approver_id_users_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "owner_approval_token_consumptions_cashier_id_users_id_fk" FOREIGN KEY ("cashier_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "owner_approval_token_consumptions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "owner_approval_token_consumptions_product_unit_id_product_units_id_fk" FOREIGN KEY ("product_unit_id") REFERENCES "public"."product_units"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "owner_approval_token_consumptions_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action,
  CONSTRAINT "chk_owner_approval_consumptions_price_positive" CHECK ("final_unit_price" > 0)
);
--> statement-breakpoint
CREATE INDEX "idx_owner_approval_consumptions_expires" ON "owner_approval_token_consumptions" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "idx_owner_approval_consumptions_sale" ON "owner_approval_token_consumptions" USING btree ("sale_id");
