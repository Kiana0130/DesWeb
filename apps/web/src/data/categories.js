/**
 * Daftar kategori resmi Cahaya Maspul.
 * Satu-satunya sumber kategori untuk beranda, katalog, form produk, dan detail produk.
 */
export const CATEGORIES = Object.freeze([
  {
    id: 'beras',
    name: 'Beras',
    slug: 'beras',
    description: 'Beras pilihan untuk kebutuhan masak harian keluarga dan usaha.',
    icon: 'rice',
  },
  {
    id: 'minyak',
    name: 'Minyak',
    slug: 'minyak',
    description: 'Minyak goreng dan minyak dapur dalam kemasan praktis.',
    icon: 'oil',
  },
  {
    id: 'gula',
    name: 'Gula',
    slug: 'gula',
    description: 'Gula pasir dan gula merah untuk masakan, kue, dan minuman.',
    icon: 'sugar',
  },
  {
    id: 'bumbu',
    name: 'Bumbu',
    slug: 'bumbu',
    description: 'Bumbu dapur siap pakai untuk menyempurnakan cita rasa masakan.',
    icon: 'spice',
  },
  {
    id: 'bahan-dapur',
    name: 'Bahan Dapur',
    slug: 'bahan-dapur',
    description: 'Tepung, bahan kue, dan kebutuhan dapur pokok lainnya.',
    icon: 'kitchen',
  },
  {
    id: 'minuman',
    name: 'Minuman',
    slug: 'minuman',
    description: 'Minuman siap seduh untuk teman bersantai di rumah.',
    icon: 'drink',
  },
])

export const CATEGORY_IDS = Object.freeze(CATEGORIES.map((category) => category.id))

export function findCategoryById(categoryId) {
  return CATEGORIES.find((category) => category.id === categoryId) ?? null
}

export function getCategoryName(categoryId) {
  return findCategoryById(categoryId)?.name ?? 'Tanpa kategori'
}
