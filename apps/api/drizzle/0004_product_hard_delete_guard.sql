-- Cahaya Maspul — Migration 0004: Controlled Unused Product Hard-Delete Guard
-- Memungkinkan Owner melakukan hard delete permanen untuk barang yang BELUM PERNAH dipakai
-- di transaksi penjualan, pesanan website, atau pembelian (mis. barang salah input / uji coba),
-- sambil tetap mempertahankan proteksi append-only penuh untuk audit_logs, sales, payments,
-- serta menolak DELETE/UPDATE normal di luar transaksi terkontrol.

CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND TG_TABLE_NAME IN ('stock_movements', 'price_histories')
     AND current_setting('app.allow_unused_product_hard_delete', true) = 'on' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Table % is append-only; UPDATE and DELETE operations are not permitted', TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;
