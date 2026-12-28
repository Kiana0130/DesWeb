/**
 * Identitas visual dasar Cahaya Maspul (fallback non-operasional).
 *
 * Seluruh informasi operasional resmi (alamat, telepon, WhatsApp, jam buka,
 * tautan peta, dan zona waktu) HARUS bersumber dari backend API:
 *   GET /api/v1/public/store-profile
 * melalui `useStoreProfileStore()`.
 *
 * Jangan menaruh nomor WhatsApp, alamat, atau jadwal rekaan di file ini.
 */
export const STORE_BRAND_FALLBACK = Object.freeze({
  storeName: 'Cahaya Maspul',
  name: 'Cahaya Maspul',
  type: 'Toko Sembako',
  tagline: 'Belanja kebutuhan harian lebih mudah',
  address: null,
  phone: null,
  whatsapp: null,
  openingHours: null,
  mapUrl: null,
  mapEmbedUrl: null,
  timezone: 'Asia/Makassar',
})

/** Alias kompatibilitas untuk judul halaman & identitas visual dasar. */
export const STORE_PROFILE = STORE_BRAND_FALLBACK
