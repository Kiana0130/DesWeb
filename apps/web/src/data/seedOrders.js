/**
 * Empat pesanan dummy awal untuk dashboard dan halaman kelola pesanan admin.
 *
 * Nama dan nomor pelanggan adalah data demonstrasi. Nilai `price` dan `name`
 * pada item disimpan sebagai snapshot saat pesanan dibuat; `subtotal` setiap
 * item = price * qty, dan `total` = jumlah seluruh subtotal item.
 */
export const SEED_ORDERS = [
  {
    id: 'ORD-024',
    customerName: 'Dina',
    customerPhone: '0812-0000-0024',
    items: [
      {
        productId: 'prd-001',
        name: 'Beras Premium 5 kg',
        price: 70000,
        qty: 1,
        subtotal: 70000,
      },
      {
        productId: 'prd-004',
        name: 'Minyak Goreng 2 L',
        price: 32000,
        qty: 1,
        subtotal: 32000,
      },
      {
        productId: 'prd-010',
        name: 'Kecap Manis 600 ml',
        price: 18000,
        qty: 1,
        subtotal: 18000,
      },
      {
        productId: 'prd-011',
        name: 'Garam Beryodium 500 g',
        price: 5000,
        qty: 1,
        subtotal: 5000,
      },
    ],
    subtotal: 125000,
    total: 125000,
    pickupTime: '15 Des 2026, 16.00',
    note: '',
    status: 'baru',
    createdAt: '2026-12-15T08:30:00+07:00',
  },
  {
    id: 'ORD-023',
    customerName: 'Budi',
    customerPhone: '0812-0000-0023',
    items: [
      {
        productId: 'prd-001',
        name: 'Beras Premium 5 kg',
        price: 70000,
        qty: 1,
        subtotal: 70000,
      },
      {
        productId: 'prd-009',
        name: 'Gula Merah 500 g',
        price: 12000,
        qty: 1,
        subtotal: 12000,
      },
    ],
    subtotal: 82000,
    total: 82000,
    pickupTime: '15 Des 2026, 14.00',
    note: 'Mohon disiapkan sebelum jam 2 siang.',
    status: 'diproses',
    createdAt: '2026-12-15T07:45:00+07:00',
  },
  {
    id: 'ORD-022',
    customerName: 'Sari',
    customerPhone: '0812-0000-0022',
    items: [
      {
        productId: 'prd-002',
        name: 'Beras Pandan Wangi 5 kg',
        price: 78000,
        qty: 2,
        subtotal: 156000,
      },
      {
        productId: 'prd-004',
        name: 'Minyak Goreng 2 L',
        price: 32000,
        qty: 1,
        subtotal: 32000,
      },
      {
        productId: 'prd-007',
        name: 'Gula Pasir 1 kg',
        price: 17000,
        qty: 1,
        subtotal: 17000,
      },
      {
        productId: 'prd-011',
        name: 'Garam Beryodium 500 g',
        price: 5000,
        qty: 1,
        subtotal: 5000,
      },
    ],
    subtotal: 210000,
    total: 210000,
    pickupTime: '14 Des 2026, 17.00',
    note: '',
    status: 'selesai',
    createdAt: '2026-12-14T16:20:00+07:00',
  },
  {
    id: 'ORD-021',
    customerName: 'Rian',
    customerPhone: '0812-0000-0021',
    items: [
      {
        productId: 'prd-013',
        name: 'Tepung Terigu 1 kg',
        price: 14000,
        qty: 1,
        subtotal: 14000,
      },
      {
        productId: 'prd-010',
        name: 'Kecap Manis 600 ml',
        price: 18000,
        qty: 1,
        subtotal: 18000,
      },
      {
        productId: 'prd-007',
        name: 'Gula Pasir 1 kg',
        price: 17000,
        qty: 1,
        subtotal: 17000,
      },
      {
        productId: 'prd-011',
        name: 'Garam Beryodium 500 g',
        price: 5000,
        qty: 1,
        subtotal: 5000,
      },
    ],
    subtotal: 54000,
    total: 54000,
    pickupTime: '14 Des 2026, 11.00',
    note: '',
    status: 'selesai',
    createdAt: '2026-12-14T09:10:00+07:00',
  },
]
