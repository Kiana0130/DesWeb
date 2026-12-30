-- ============================================================================
-- Migration 0003: Collaborative Restock Shopping Notes (Daftar Belanja Kulakan)
-- ============================================================================
-- Mendukung pencatatan bersama barang yang mau habis untuk kulakan ke
-- Bengalon, Sangatta, atau pesan ke Sales/Agen, tersinkron antar HP keluarga
-- dan Website Admin tanpa menyentuh tabel migrasi historis sebelumnya.

CREATE TABLE "shopping_notes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid REFERENCES "products"("id") ON DELETE SET NULL,
  "item_name" varchar(200) NOT NULL,
  "qty_label" varchar(80) NOT NULL,
  "source_channel" varchar(24) NOT NULL DEFAULT 'BENGALON',
  "supplier_or_note" varchar(300),
  "is_bought" boolean NOT NULL DEFAULT false,
  "created_by" uuid NOT NULL REFERENCES "users"("id"),
  "checked_by" uuid REFERENCES "users"("id"),
  "checked_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT NOW(),
  "updated_at" timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT "chk_shopping_notes_channel" CHECK ("source_channel" IN ('BENGALON', 'SANGATTA', 'SALES_AGENT', 'OTHER')),
  CONSTRAINT "chk_shopping_notes_item_name_nonempty" CHECK (char_length(btrim("item_name")) > 0),
  CONSTRAINT "chk_shopping_notes_qty_nonempty" CHECK (char_length(btrim("qty_label")) > 0)
);
--> statement-breakpoint
CREATE INDEX "idx_shopping_notes_status_channel" ON "shopping_notes" ("is_bought", "source_channel", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_shopping_notes_product" ON "shopping_notes" ("product_id") WHERE "product_id" IS NOT NULL;
