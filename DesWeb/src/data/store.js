/**
 * Profil toko — satu sumber informasi identitas Cahaya Maspul.
 *
 * Informasi operasional yang belum ditetapkan secara resmi sengaja dibiarkan
 * `null` agar tidak menampilkan data rekaan. Isi nilai di sini ketika data
 * resmi sudah tersedia; seluruh halaman membaca konfigurasi ini.
 */
export const STORE_PROFILE = Object.freeze({
  name: 'Cahaya Maspul',
  type: 'Toko Sembako',
  tagline: 'Belanja kebutuhan harian lebih mudah',

  address: 'Kaliorang',
  phone: '081234567890',
  whatsapp: '081234567890',
  openingHours: '07.00 - 21.00',

  mapUrl: 'https://maps.app.goo.gl/MmNnB977vERb2YCN8',
  mapEmbedUrl:
    'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d396.87155014257445!2d117.83493711202526!3d0.8962843227331695!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x320b9d6edbbcc93d%3A0x115ade8cd82888db!2sAriel%20cell!5e0!3m2!1sid!2sid!4v1797408979246!5m2!1sid!2sid',

  isDemoData: true,
  dataNotice:
    'Profil toko masih berupa data demonstrasi. Informasi operasional resmi belum dikonfigurasi.',
})

export const DEMO_DATA_NOTICE = STORE_PROFILE.dataNotice