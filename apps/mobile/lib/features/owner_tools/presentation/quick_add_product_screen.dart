import 'dart:io';

import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../scanner/presentation/scanner_screen.dart';
import '../../sync/presentation/sync_controller.dart';
import '../data/owner_catalog_repository.dart';

/// Halaman Tambah Barang Cepat khusus `OWNER` di aplikasi HP:
/// 1 layar untuk scan barcode, jepret foto, pilih/buat kategori, harga eceran/grosir, dan stok awal.
class QuickAddProductScreen extends StatefulWidget {
  const QuickAddProductScreen({super.key, this.initialBarcode});

  final String? initialBarcode;

  @override
  State<QuickAddProductScreen> createState() => _QuickAddProductScreenState();
}

class _QuickAddProductScreenState extends State<QuickAddProductScreen> {
  late final OwnerCatalogRepository _repo;
  final _picker = ImagePicker();

  final _nameCtrl = TextEditingController();
  final _baseUnitNameCtrl = TextEditingController(text: 'Pcs');
  final _baseUnitSymbolCtrl = TextEditingController(text: 'pcs');
  final _baseSellPriceCtrl = TextEditingController();
  final _baseBarcodeCtrl = TextEditingController();

  final _wholesaleNameCtrl = TextEditingController(text: 'Renteng');
  final _wholesaleSymbolCtrl = TextEditingController(text: 'rtg');
  final _wholesaleQtyCtrl = TextEditingController(text: '10');
  final _wholesalePriceCtrl = TextEditingController();
  final _wholesaleBarcodeCtrl = TextEditingController();
  final _eggHalfPriceCtrl = TextEditingController();
  final _eggFullPriceCtrl = TextEditingController();

  final _openingQtyCtrl = TextEditingController();
  final _openingCostCtrl = TextEditingController();
  final _packStockCtrl = TextEditingController();
  final _packBuyCostCtrl = TextEditingController();
  final _newCatCtrl = TextEditingController();

  List<OwnerCategoryOption> _categories = const [];
  String? _selectedCategoryId;
  // 'single' | 'wholesale' | 'egg'
  String _sellPreset = 'single';
  bool _isWebVisible = true;
  bool _loadingCategories = true;
  bool _seedingCategories = false;
  bool _saving = false;
  String? _photoPath;
  String? _error;

  @override
  void initState() {
    super.initState();
    _repo = OwnerCatalogRepository(apiClient: context.read<PosApiClient>());
    if (widget.initialBarcode != null) {
      _baseBarcodeCtrl.text = widget.initialBarcode!;
    }
    _loadCategories();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _baseUnitNameCtrl.dispose();
    _baseUnitSymbolCtrl.dispose();
    _baseSellPriceCtrl.dispose();
    _baseBarcodeCtrl.dispose();
    _wholesaleNameCtrl.dispose();
    _wholesaleSymbolCtrl.dispose();
    _wholesaleQtyCtrl.dispose();
    _wholesalePriceCtrl.dispose();
    _wholesaleBarcodeCtrl.dispose();
    _eggHalfPriceCtrl.dispose();
    _eggFullPriceCtrl.dispose();
    _openingQtyCtrl.dispose();
    _openingCostCtrl.dispose();
    _packStockCtrl.dispose();
    _packBuyCostCtrl.dispose();
    _newCatCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadCategories() async {
    setState(() {
      _loadingCategories = true;
      _error = null;
    });
    try {
      final list = await _repo.listCategories();
      if (!mounted) return;
      setState(() {
        _categories = list;
        if (_selectedCategoryId == null && list.isNotEmpty) {
          _selectedCategoryId = list.first.id;
        }
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.userMessage);
    } finally {
      if (mounted) setState(() => _loadingCategories = false);
    }
  }

  Future<void> _seedStandardCategories() async {
    setState(() {
      _seedingCategories = true;
      _error = null;
    });
    try {
      final count = await _repo.seedStandardCategories();
      await _loadCategories();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$count kategori sembako standar siap dipilih.')),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.userMessage);
    } finally {
      if (mounted) setState(() => _seedingCategories = false);
    }
  }

  Future<void> _showCreateCategoryDialog() async {
    _newCatCtrl.clear();
    final createdName = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Kategori Baru'),
        content: TextField(
          controller: _newCatCtrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'Mis. Mie Instan, Jajanan, Beras'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Batal')),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(_newCatCtrl.text.trim()),
            child: const Text('Tambah'),
          ),
        ],
      ),
    );
    if (createdName == null || createdName.isEmpty) return;

    try {
      final cat = await _repo.createCategory(createdName, sortOrder: _categories.length + 1);
      await _loadCategories();
      if (!mounted) return;
      setState(() => _selectedCategoryId = cat.id);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.userMessage);
    }
  }

  Future<void> _scanBarcodeInto(TextEditingController target) async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => const ScannerScreen(mode: ScannerMode.pickCode),
      ),
    );
    if (code != null && code.trim().isNotEmpty && mounted) {
      setState(() => target.text = code.trim());
    }
  }

  Future<void> _pickPhoto(ImageSource source) async {
    try {
      final file = await _picker.pickImage(
        source: source,
        maxWidth: 1200,
        maxHeight: 1200,
        imageQuality: 85,
      );
      if (file != null && mounted) {
        setState(() => _photoPath = file.path);
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Gagal mengambil foto: $e')),
      );
    }
  }

  void _applyShortcut(String kind) {
    setState(() {
      _sellPreset = 'wholesale';
      if (kind == 'renteng') {
        _baseUnitNameCtrl.text = 'Sachet';
        _baseUnitSymbolCtrl.text = 'sct';
        _wholesaleNameCtrl.text = 'Renteng';
        _wholesaleSymbolCtrl.text = 'rtg';
        _wholesaleQtyCtrl.text = '10';
      } else if (kind == 'dus_mie') {
        _baseUnitNameCtrl.text = 'Bungkus';
        _baseUnitSymbolCtrl.text = 'bks';
        _wholesaleNameCtrl.text = 'Dus';
        _wholesaleSymbolCtrl.text = 'dus';
        _wholesaleQtyCtrl.text = '40';
      } else if (kind == 'dus_minuman') {
        _baseUnitNameCtrl.text = 'Gelas / Botol';
        _baseUnitSymbolCtrl.text = 'pcs';
        _wholesaleNameCtrl.text = 'Dus';
        _wholesaleSymbolCtrl.text = 'dus';
        _wholesaleQtyCtrl.text = '24';
      } else if (kind == 'box_jajan') {
        _baseUnitNameCtrl.text = 'Pcs';
        _baseUnitSymbolCtrl.text = 'pcs';
        _wholesaleNameCtrl.text = 'Box';
        _wholesaleSymbolCtrl.text = 'box';
        _wholesaleQtyCtrl.text = '12';
      } else if (kind == 'slop_rokok') {
        _baseUnitNameCtrl.text = 'Bungkus';
        _baseUnitSymbolCtrl.text = 'bks';
        _wholesaleNameCtrl.text = 'Slop';
        _wholesaleSymbolCtrl.text = 'slop';
        _wholesaleQtyCtrl.text = '10';
        _isWebVisible = false;
      }
    });
  }

  Future<void> _submit() async {
    if (_saving) return;
    final name = _nameCtrl.text.trim();
    final catId = _selectedCategoryId;
    final basePrice = int.tryParse(_baseSellPriceCtrl.text.trim()) ?? 0;

    if (name.isEmpty) {
      setState(() => _error = 'Nama barang wajib diisi.');
      return;
    }
    if (catId == null || catId.isEmpty) {
      setState(() => _error = 'Pilih kategori dulu (atau klik Isi 12 Kategori Toko).');
      return;
    }
    if (basePrice <= 0) {
      setState(() => _error = 'Harga jual wajib lebih dari Rp0.');
      return;
    }

    int? wQty;
    int? wPrice;
    int? eggHalf;
    int? eggFull;
    if (_sellPreset == 'egg') {
      eggHalf = int.tryParse(_eggHalfPriceCtrl.text.trim());
      eggFull = int.tryParse(_eggFullPriceCtrl.text.trim()) ?? 0;
      if (eggFull <= 0) {
        setState(() => _error = 'Harga 1 Rak Telur (30 butir) wajib lebih dari Rp0.');
        return;
      }
    } else if (_sellPreset == 'wholesale') {
      wQty = int.tryParse(_wholesaleQtyCtrl.text.trim()) ?? 0;
      wPrice = int.tryParse(_wholesalePriceCtrl.text.trim()) ?? 0;
      if (_wholesaleNameCtrl.text.trim().isEmpty || wQty <= 1 || wPrice <= 0) {
        setState(() => _error = 'Isi nama grosir, jumlah isi (> 1), dan harga grosir (> Rp0).');
        return;
      }
    }

    final openingQty = double.tryParse(_openingQtyCtrl.text.trim().replaceAll(',', '.')) ?? 0;
    final openingCost = double.tryParse(_openingCostCtrl.text.trim().replaceAll(',', '.')) ?? 0;

    setState(() {
      _saving = true;
      _error = null;
    });

    try {
      final result = await _repo.createProductComplete(
        name: name,
        categoryId: catId,
        baseUnitName: _baseUnitNameCtrl.text.trim().isEmpty ? 'Pcs' : _baseUnitNameCtrl.text.trim(),
        baseUnitSymbol:
            _baseUnitSymbolCtrl.text.trim().isEmpty ? 'pcs' : _baseUnitSymbolCtrl.text.trim(),
        baseSellPrice: basePrice,
        baseBarcode: _baseBarcodeCtrl.text.trim(),
        isWebVisible: _isWebVisible,
        isEggTrayPreset: _sellPreset == 'egg',
        eggHalfTrayPrice: eggHalf,
        eggFullTrayPrice: eggFull,
        includeWholesale: _sellPreset == 'wholesale',
        wholesaleName: _wholesaleNameCtrl.text.trim(),
        wholesaleSymbol: _wholesaleSymbolCtrl.text.trim(),
        wholesaleQtyInside: wQty,
        wholesaleSellPrice: wPrice,
        wholesaleBarcode: _wholesaleBarcodeCtrl.text.trim(),
        openingQty: openingQty,
        openingUnitCost: openingCost,
        photoFilePath: _photoPath,
      );

      if (!mounted) return;
      // Langsung sinkronkan katalog SQLite agar barang baru langsung muncul di Cek Harga!
      await context.read<SyncController>().syncNow(forceFull: true);

      if (!mounted) return;
      final extra = result.notices.isEmpty ? '' : ' (${result.notices.join(', ')})';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Tersimpan: ${result.name}$extra')),
      );
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.userMessage);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Tambah Barang Cepat')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // 1. Scan Barcode & Foto Cepat
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '1. Scan Barcode & Foto (Opsional)',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          key: const Key('quick-add-barcode-input'),
                          controller: _baseBarcodeCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Barcode Kemasan',
                            hintText: 'Scan atau kosongkan',
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton.icon(
                        key: const Key('quick-add-scan-barcode-btn'),
                        onPressed: () => _scanBarcodeInto(_baseBarcodeCtrl),
                        icon: const Icon(Icons.qr_code_scanner, size: 18),
                        label: const Text('Scan'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _pickPhoto(ImageSource.camera),
                          icon: const Icon(Icons.camera_alt_outlined, size: 18),
                          label: const Text('Foto Kamera'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _pickPhoto(ImageSource.gallery),
                          icon: const Icon(Icons.photo_library_outlined, size: 18),
                          label: const Text('Dari Galeri'),
                        ),
                      ),
                    ],
                  ),
                  if (_photoPath != null) ...[
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(10),
                          child: Image.file(
                            File(_photoPath!),
                            width: 64,
                            height: 64,
                            fit: BoxFit.cover,
                          ),
                        ),
                        const SizedBox(width: 12),
                        const Expanded(
                          child: Text('Foto siap diunggah', style: TextStyle(fontSize: 12)),
                        ),
                        TextButton(
                          onPressed: () => setState(() => _photoPath = null),
                          child: const Text('Hapus'),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // 2. Nama & Kategori
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '2. Nama & Kategori Barang',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    key: const Key('quick-add-name-input'),
                    controller: _nameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Nama Barang *',
                      hintText: 'Contoh: Roma Kelapa 300g, Indomie Goreng, Beras 10 kg',
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (_loadingCategories)
                    const LinearProgressIndicator()
                  else if (_categories.isEmpty) ...[
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.creamBg,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Text(
                        'Belum ada kategori. Buat otomatis 12 kategori sesuai isi toko kamu:',
                        style: TextStyle(fontSize: 12, color: AppColors.warning),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: FilledButton.icon(
                            onPressed: _seedingCategories ? null : _seedStandardCategories,
                            icon: const Icon(Icons.auto_awesome, size: 18),
                            label: Text(_seedingCategories ? 'Membuat...' : 'Isi 12 Kategori Toko'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        OutlinedButton(
                          onPressed: _showCreateCategoryDialog,
                          child: const Text('+ Manual'),
                        ),
                      ],
                    ),
                  ] else
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: _selectedCategoryId,
                            decoration: const InputDecoration(labelText: 'Kategori *'),
                            items: _categories
                                .map((c) => DropdownMenuItem(value: c.id, child: Text(c.name)))
                                .toList(),
                            onChanged: (v) => setState(() => _selectedCategoryId = v),
                          ),
                        ),
                        const SizedBox(width: 8),
                        IconButton.outlined(
                          onPressed: _showCreateCategoryDialog,
                          icon: const Icon(Icons.add),
                          tooltip: 'Buat Kategori Baru',
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // 3. Cara Jual & Harga
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '3. Harga Jual',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                  ),
                  const SizedBox(height: 8),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'single', label: Text('Biasa')),
                      ButtonSegment(value: 'wholesale', label: Text('+ Grosir')),
                      ButtonSegment(value: 'egg', label: Text('Telur')),
                    ],
                    selected: {_sellPreset},
                    onSelectionChanged: (s) {
                      setState(() {
                        _sellPreset = s.first;
                        if (_sellPreset == 'egg') {
                          _baseUnitNameCtrl.text = 'Butir';
                          _baseUnitSymbolCtrl.text = 'btr';
                        }
                      });
                    },
                  ),
                  if (_sellPreset == 'wholesale') ...[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        ActionChip(
                          label: const Text('Kopi / Bumbu (Renteng 10)', style: TextStyle(fontSize: 12)),
                          onPressed: () => _applyShortcut('renteng'),
                        ),
                        ActionChip(
                          label: const Text('Mie (Dus 40)', style: TextStyle(fontSize: 12)),
                          onPressed: () => _applyShortcut('dus_mie'),
                        ),
                        ActionChip(
                          label: const Text('Minuman (Dus 24)', style: TextStyle(fontSize: 12)),
                          onPressed: () => _applyShortcut('dus_minuman'),
                        ),
                        ActionChip(
                          label: const Text('Wafer / Jajan (Box 12)', style: TextStyle(fontSize: 12)),
                          onPressed: () => _applyShortcut('box_jajan'),
                        ),
                        ActionChip(
                          label: const Text('Rokok (Slop 10)', style: TextStyle(fontSize: 12)),
                          onPressed: () => _applyShortcut('slop_rokok'),
                        ),
                      ],
                    ),
                  ],
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _baseUnitNameCtrl,
                          decoration: const InputDecoration(labelText: 'Nama Satuan'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      SizedBox(
                        width: 90,
                        child: TextField(
                          controller: _baseUnitSymbolCtrl,
                          decoration: const InputDecoration(labelText: 'Simbol'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    key: const Key('quick-add-price-input'),
                    controller: _baseSellPriceCtrl,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      labelText: _sellPreset == 'single'
                          ? 'Harga Jual (Rp) *'
                          : 'Harga Eceran (Rp) *',
                      hintText: 'Contoh: 3500',
                    ),
                  ),
                  if (_sellPreset == 'egg') ...[
                    const Divider(height: 22),
                    const Text(
                      'Harga Telur per Rak',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _eggHalfPriceCtrl,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                              labelText: '1/2 Rak (15 btr)',
                              hintText: 'Opsional',
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: _eggFullPriceCtrl,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                              labelText: '1 Rak (30 btr) *',
                              hintText: 'Contoh: 58000',
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                  if (_sellPreset == 'wholesale') ...[
                    const Divider(height: 22),
                    const Text(
                      'Harga Grosir (Renteng / Box / Dus / Slop)',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _wholesaleNameCtrl,
                            decoration: const InputDecoration(labelText: 'Nama Grosir'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        SizedBox(
                          width: 100,
                          child: TextField(
                            controller: _wholesaleQtyCtrl,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(labelText: 'Isi brp?'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _wholesalePriceCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'Harga Grosir (Rp) *',
                        hintText: 'Contoh: 18000 atau 125000',
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _wholesaleBarcodeCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Barcode Dus / Pack (opsional)',
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        IconButton.outlined(
                          onPressed: () => _scanBarcodeInto(_wholesaleBarcodeCtrl),
                          icon: const Icon(Icons.qr_code_scanner),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // 4. Stok Awal & Harga Beli (Opsional) dengan Kalkulator Satuan Besar (Rak / Dus / Renteng)
          Builder(
            builder: (_) {
              final baseName = _baseUnitNameCtrl.text.trim().isEmpty
                  ? 'Pcs'
                  : _baseUnitNameCtrl.text.trim();
              final isEgg = _sellPreset == 'egg';
              final isWholesale = _sellPreset == 'wholesale';
              final packName = isEgg
                  ? 'Rak'
                  : (_wholesaleNameCtrl.text.trim().isEmpty
                      ? 'Dus/Renteng'
                      : _wholesaleNameCtrl.text.trim());
              final packSize = isEgg
                  ? 30
                  : (int.tryParse(_wholesaleQtyCtrl.text.trim()) ?? 10).clamp(2, 10000);

              return Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        '4. Stok Awal & Harga Beli (dalam $baseName)',
                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                      ),
                      const SizedBox(height: 6),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.infoBg,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: AppColors.infoBorder),
                        ),
                        child: Text(
                          isEgg
                              ? 'Stok & modal selalu dicatat per Butir (satuan terkecil) agar penjualan eceran & rak otomatis terpotong. Contoh: punya 10 rak = 300 butir.'
                              : isWholesale
                                  ? 'Stok & modal dicatat per $baseName (satuan terkecil). Contoh: punya 2 $packName × $packSize = ${packSize * 2} $baseName.'
                                  : 'Stok & harga beli dicatat per $baseName. Boleh dikosongkan (0) kalau mau mencatat harga dulu.',
                          style: const TextStyle(fontSize: 12, color: AppColors.info),
                        ),
                      ),
                      if (isEgg || isWholesale) ...[
                        const SizedBox(height: 10),
                        Text(
                          'Hitung Cepat dari $packName (isi $packSize $baseName) — opsional:',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: AppColors.forest,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: _packStockCtrl,
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                decoration: InputDecoration(
                                  labelText: 'Jumlah $packName',
                                  hintText: isEgg ? 'Mis. 10 rak' : 'Mis. 2',
                                  isDense: true,
                                ),
                                onChanged: (val) {
                                  final packs = double.tryParse(val.trim().replaceAll(',', '.'));
                                  if (packs != null && packs > 0) {
                                    final totalBase = (packs * packSize).round();
                                    _openingQtyCtrl.text = '$totalBase';
                                  }
                                },
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: TextField(
                                controller: _packBuyCostCtrl,
                                keyboardType: TextInputType.number,
                                decoration: InputDecoration(
                                  labelText: 'Modal di Agen 1 $packName (Rp)',
                                  hintText: isEgg ? 'Mis. 54000' : 'Mis. 112000',
                                  isDense: true,
                                ),
                                onChanged: (val) {
                                  final packCost = double.tryParse(val.trim());
                                  if (packCost != null && packCost > 0 && packSize > 0) {
                                    final perBase = (packCost / packSize).round();
                                    _openingCostCtrl.text = '$perBase';
                                  }
                                },
                              ),
                            ),
                          ],
                        ),
                      ],
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _openingQtyCtrl,
                              keyboardType: const TextInputType.numberWithOptions(decimal: true),
                              decoration: InputDecoration(
                                labelText: 'Stok Awal ($baseName)',
                                hintText: isEgg ? 'Mis. 300' : 'Boleh 0 dulu',
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: _openingCostCtrl,
                              keyboardType: TextInputType.number,
                              decoration: InputDecoration(
                                labelText: 'Modal Agen / $baseName (Rp)',
                                hintText: isEgg ? 'Mis. 1800' : 'Bukan harga jual',
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      const Text(
                        'Catatan: "Modal Agen" adalah harga beli kita saat kulakan (BUKAN harga jual ke pembeli), boleh kosong jika belum tahu. Jika stok dibiarkan 0, nanti bisa diisi lewat tombol "Atur Stok".',
                        style: TextStyle(fontSize: 12, color: AppColors.muted),
                      ),
                      const SizedBox(height: 8),
                      SwitchListTile(
                        contentPadding: EdgeInsets.zero,
                        title: const Text(
                          'Tampilkan di Website Pelanggan',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                        ),
                        subtitle: const Text(
                          'Matikan untuk barang seperti Rokok agar hanya muncul di Cek Harga & Kasir.',
                          style: TextStyle(fontSize: 12),
                        ),
                        value: _isWebVisible,
                        onChanged: (v) => setState(() => _isWebVisible = v),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.dangerBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                _error!,
                style: const TextStyle(color: AppColors.danger, fontWeight: FontWeight.w600),
              ),
            ),
          ],
          const SizedBox(height: 16),
          SizedBox(
            height: 50,
            child: FilledButton.icon(
              key: const Key('quick-add-submit-btn'),
              onPressed: _saving ? null : _submit,
              icon: _saving
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  : const Icon(Icons.save),
              label: Text(_saving ? 'Menyimpan...' : 'Simpan Barang'),
            ),
          ),
          const SizedBox(height: 24),
        ],
      ),
    );
  }
}
