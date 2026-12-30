import 'package:material_ui/material_ui.dart';

import '../../../core/theme/app_theme.dart';

/// Halaman Panduan & Tutorial Singkat di dalam APK POS Cahaya Maspul
/// agar seluruh anggota keluarga mudah melihat ulang cara pakai tanpa bingung.
class GuideScreen extends StatelessWidget {
  const GuideScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Panduan & Cara Pakai')),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.md),
        children: [
          Container(
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: AppColors.mintBg,
              borderRadius: BorderRadius.circular(AppRadius.lg),
              border: Border.all(color: AppColors.brand.withValues(alpha: 0.45)),
            ),
            child: const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Buku Panduan Toko Cahaya Maspul',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w800,
                    color: AppColors.forest,
                  ),
                ),
                SizedBox(height: AppSpacing.xxs),
                Text(
                  'Kapan pun lupa cara isi stok, ubah harga, atau catat barang baru, buka panduan ini lewat ikon (?) di atas atau menu Toko.',
                  style: AppText.bodyMuted,
                ),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          const _GuideCard(
            icon: Icons.add_box_outlined,
            title: '1. Cara Isi Stok Jika Stok 0 (Habis)',
            bullets: [
              'Di tab Cek Harga, barang yang stoknya 0 punya tanda merah "Stok Habis · Ketuk Isi Stok". Langsung ketuk tanda merah itu (atau ikon kotak tambah hijau).',
              'Pilih tombol cepat kemasan (mis. +1 Rak (+30 btr) untuk Telur, atau +1 Dus (+40 bks) untuk Mie) lalu tekan Simpan Tambah Stok.',
              'Atau buka tab Toko → Ubah Harga & Tambah Stok.',
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          const _GuideCard(
            icon: Icons.calculate_outlined,
            title: '2. Penjelasan Stok Awal & Harga Beli (Modal)',
            bullets: [
              'Stok dan harga modal selalu dicatat per satuan terkecil supaya jual eceran maupun dus/rak terpotong otomatis.',
              'Contoh Telur: satuan terkecil = Butir. Punya 10 rak = 300 butir. Beli 1 rak Rp54.000 = modal Rp1.800/butir.',
              'Contoh Mie Dus (isi 40): punya 2 dus = 80 bungkus. Beli 1 dus Rp112.000 = modal Rp2.800/bungkus.',
              'Gunakan kotak "Hitung Cepat dari Rak / Dus / Renteng" di form Tambah Barang — tinggal masukkan jumlah rak/dus & harga belinya, aplikasi otomatis menghitung!',
              'Boleh dikosongkan (0) kalau mau mencatat harga dulu, lalu isi stok belakangan.',
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          const _GuideCard(
            icon: Icons.category_outlined,
            title: '3. Telur & Barang Lain Masuk Kategori Mana?',
            bullets: [
              'Toko punya 12 kategori resmi: Sembako & Beras, Telur (punya kategori sendiri!), Mie & Makanan Instan, Minuman & Air Galon, Kopi/Teh/Susu, Biskuit/Wafer/Snack, Bumbu & Saus, Roti & Kue, Sabun/Popok/Kebersihan, Plastik/Thinwall/Kemasan, Rokok & Korek, dan Lainnya.',
              'Kalau di HP belum muncul kategori Telur, buka Tambah Barang Baru → ketuk tombol "Isi 12 Kategori Toko" (otomatis menambah kategori yang kurang tanpa menduplikasi).',
              'Khusus Rokok & Korek, tombol "Tampilkan di Website Pelanggan" otomatis dimatikan agar hanya muncul di Cek Harga & Kasir keluarga.',
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          const _GuideCard(
            icon: Icons.sell_outlined,
            title: '4. Cek Harga & Ubah Harga 1 Sentuhan',
            bullets: [
              'Buka tab Cek Harga → ketik sebagian nama barang (mis. "telur", "darmi", "thinwall") atau tekan tombol "Scan Cek Harga" di bawah layar.',
              'Semua harga satuan (butir, 1/2 rak, 1 rak / bungkus, dus) langsung tampil sekaligus.',
              'Bekerja meski internet sedang mati (memakai data tersimpan di HP).',
              'Khusus Owner: ketuk ikon pensil di kartu barang untuk langsung mengganti harga jual.',
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          const _GuideCard(
            icon: Icons.shopping_basket_outlined,
            title: '5. Daftar Belanja Kulakan (Bengalon / Sangatta / Sales)',
            bullets: [
              'Saat barang mulai habis, ketuk ikon tambah daftar biru di kartu barang atau buka tab Belanja → Catat Belanja.',
              'Pilih tujuan belanja: Bengalon, Sangatta, Sales / Agen, atau Lainnya.',
              'Tetap bisa dibuka & dicentang saat sinyal hilang di perjalanan, lalu sinkron otomatis begitu ada sinyal.',
              'Tekan "Salin WA" di bawah layar untuk langsung kirim daftar belanja lewat WhatsApp.',
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          const _GuideCard(
            icon: Icons.print_outlined,
            title: '6. Kasir & Printer Bluetooth AccessGO',
            bullets: [
              'Untuk cetak struk AccessGO: izinkan "Perangkat di sekitar" (Bluetooth) di Pengaturan HP → buka tab Toko/Perangkat → Kelola Printer Thermal → pilih AccessGO.',
              'Saat bayar tunai di layar Checkout, gunakan chip cepat Uang Pas / Rp50.000 / Rp100.000 lalu tekan Selesaikan Transaksi di bagian bawah.',
            ],
          ),
          const SizedBox(height: AppSpacing.xl),
        ],
      ),
    );
  }
}

class _GuideCard extends StatelessWidget {
  const _GuideCard({
    required this.icon,
    required this.title,
    required this.bullets,
  });

  final IconData icon;
  final String title;
  final List<String> bullets;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icon, color: AppColors.forest, size: 22),
                const SizedBox(width: AppSpacing.xs),
                Expanded(child: Text(title, style: AppText.sectionTitle)),
              ],
            ),
            const SizedBox(height: AppSpacing.xs),
            ...bullets.map(
              (text) => Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.xs),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('• ', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.forest)),
                    Expanded(child: Text(text, style: AppText.body)),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
