import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/decimal_qty.dart';
import '../../../core/utils/formatters.dart';
import '../../cart/presentation/cart_controller.dart';
import '../../catalog/data/catalog_repository.dart';
import '../../catalog/domain/catalog_models.dart';

enum ScannerMode {
  /// Scan untuk langsung melihat harga semua satuan & stok tanpa memaksa masuk keranjang.
  priceCheck,

  /// Scan beruntun untuk langsung memasukkan barang ke keranjang kasir.
  cashier,

  /// Scan untuk mengambil angka/string barcode (dipakai saat Owner tambah/edit barang).
  pickCode,
}

/// Scanner kamera Barcode Pabrik & QR Internal multi-mode:
/// - Meminta izin kamera secara eksplisit (Android 10+ / MIUI / HyperOS friendly)
/// - Menyediakan tombol "Izinkan Kamera" & "Buka Pengaturan HP" bila izin ditolak
/// - Menampilkan detail error kamera asli bila terjadi kendala hardware
/// - Fallback input kode manual tetap tersedia kapan saja.
class ScannerScreen extends StatefulWidget {
  const ScannerScreen({
    super.key,
    this.enableCamera = true,
    this.mode = ScannerMode.cashier,
    this.onGoToCart,
  });

  final bool enableCamera;
  final ScannerMode mode;
  final VoidCallback? onGoToCart;

  @override
  State<ScannerScreen> createState() => _ScannerScreenState();
}

enum _CameraPermissionView { checking, granted, denied, permanentlyDenied }

class _ScannerScreenState extends State<ScannerScreen> with WidgetsBindingObserver {
  MobileScannerController? _scannerController;
  final TextEditingController _manualCodeCtrl = TextEditingController();

  _CameraPermissionView _permissionState = _CameraPermissionView.checking;
  bool _lookingUp = false;
  bool _pickedPopped = false;
  String? _lastScannedCode;
  DateTime? _lastScanAt;
  CodeLookupResult? _lastFound;
  ProductWithUnits? _lastFoundProduct;
  String? _statusMessage;
  bool _isError = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (widget.enableCamera) {
      _ensureCameraPermission(requestIfNeeded: true);
    } else {
      _permissionState = _CameraPermissionView.denied;
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _scannerController?.dispose();
    _manualCodeCtrl.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && widget.enableCamera) {
      // Saat user kembali dari Pengaturan HP setelah memberi izin kamera, cek ulang otomatis.
      _ensureCameraPermission(requestIfNeeded: false);
    }
  }

  Future<void> _ensureCameraPermission({required bool requestIfNeeded}) async {
    try {
      var status = await Permission.camera.status;
      if (!status.isGranted && !status.isPermanentlyDenied && requestIfNeeded) {
        status = await Permission.camera.request();
      }
      if (!mounted) return;

      if (status.isGranted) {
        _scannerController ??= MobileScannerController(
          detectionSpeed: DetectionSpeed.normal,
          facing: CameraFacing.back,
        );
        setState(() => _permissionState = _CameraPermissionView.granted);
      } else if (status.isPermanentlyDenied || status.isRestricted) {
        setState(() => _permissionState = _CameraPermissionView.permanentlyDenied);
      } else {
        setState(() => _permissionState = _CameraPermissionView.denied);
      }
    } catch (_) {
      // Fallback di lingkungan unit/widget test tanpa platform channel permission_handler
      if (!mounted) return;
      if (widget.enableCamera) {
        _scannerController ??= MobileScannerController(
          detectionSpeed: DetectionSpeed.normal,
          facing: CameraFacing.back,
        );
        setState(() => _permissionState = _CameraPermissionView.granted);
      }
    }
  }

  String get _appBarTitle => switch (widget.mode) {
    ScannerMode.priceCheck => 'Scan Cek Harga',
    ScannerMode.cashier => 'Scan Kasir',
    ScannerMode.pickCode => 'Scan Barcode Barang',
  };

  Future<void> _handleBarcodeDetected(BarcodeCapture capture) async {
    for (final barcode in capture.barcodes) {
      final raw = barcode.rawValue?.trim();
      if (raw == null || raw.isEmpty) continue;

      final now = DateTime.now();
      if (_lastScannedCode == raw &&
          _lastScanAt != null &&
          now.difference(_lastScanAt!) < const Duration(milliseconds: 1800)) {
        return;
      }
      _lastScannedCode = raw;
      _lastScanAt = now;
      HapticFeedback.mediumImpact();

      if (widget.mode == ScannerMode.pickCode) {
        if (!_pickedPopped && mounted) {
          _pickedPopped = true;
          Navigator.of(context).pop<String>(raw);
        }
        return;
      }

      await _lookupCode(raw);
      return;
    }
  }

  Future<void> _lookupCode(String rawCode) async {
    final code = rawCode.trim();
    if (code.isEmpty || _lookingUp) return;

    if (widget.mode == ScannerMode.pickCode) {
      if (!_pickedPopped && mounted) {
        _pickedPopped = true;
        Navigator.of(context).pop<String>(code);
      }
      return;
    }

    setState(() {
      _lookingUp = true;
      _statusMessage = null;
      _isError = false;
      _lastFound = null;
      _lastFoundProduct = null;
    });

    try {
      final connectivity = context.read<ConnectivityService>();
      final catalogRepo = context.read<CatalogRepository>();
      final result = await catalogRepo.lookupByCode(code, isOnline: connectivity.isOnline);

      if (!mounted) return;
      if (result == null) {
        setState(() {
          _isError = true;
          _statusMessage = 'Barcode "$code" belum terdaftar di katalog toko.';
        });
        return;
      }

      final fullProduct = await catalogRepo.getProductById(result.productId);
      if (!mounted) return;

      setState(() {
        _lastFound = result;
        _lastFoundProduct = fullProduct;
      });

      if (widget.mode == ScannerMode.priceCheck) {
        setState(() {
          _isError = false;
          _statusMessage = result.fromCache
              ? 'Harga dari cache lokal (offline).'
              : 'Harga terbaru dari server.';
        });
        return;
      }

      // Mode Kasir: langsung tambahkan ke keranjang
      await _addFoundToCart(result);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isError = true;
        _statusMessage = e.userMessage;
      });
    } finally {
      if (mounted) setState(() => _lookingUp = false);
    }
  }

  Future<void> _addFoundToCart(CodeLookupResult result, {CachedProductUnit? specificUnit}) async {
    final cart = context.read<CartController>();
    final err = await cart.addOrIncrementItem(
      productUnitId: specificUnit?.id ?? result.productUnitId,
      productId: result.productId,
      productName: result.productName,
      unitName: specificUnit?.name ?? result.unitName,
      unitSymbol: specificUnit?.unitSymbol ?? result.unitSymbol,
      qty: DecimalQty.one,
      defaultUnitPrice: specificUnit?.sellPrice ?? result.sellPrice,
      allowFractionalQty: specificUnit?.allowFractionalQty ?? result.allowFractionalQty,
      codeScanned: result.code,
    );

    if (!mounted) return;
    if (err != null) {
      setState(() {
        _isError = true;
        _statusMessage = err;
      });
    } else {
      final unitLabel = specificUnit?.name ?? result.unitName;
      final unitPrice = specificUnit?.sellPrice ?? result.sellPrice;
      setState(() {
        _isError = false;
        _statusMessage = result.fromCache
            ? 'Masuk draft dari cache offline: ${result.productName} ($unitLabel). Perlu validasi saat online.'
            : 'Ditambahkan ke kasir: ${result.productName} ($unitLabel) · ${PosFormatters.rupiah(unitPrice)}';
      });
    }
  }

  Widget _buildCameraArea() {
    if (!widget.enableCamera) return const SizedBox.shrink();

    if (_permissionState == _CameraPermissionView.checking) {
      return Container(
        height: 240,
        width: double.infinity,
        color: AppColors.ink,
        alignment: Alignment.center,
        child: const Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(color: Colors.white),
            SizedBox(height: 10),
            Text('Memeriksa izin kamera...', style: TextStyle(color: Colors.white)),
          ],
        ),
      );
    }

    if (_permissionState == _CameraPermissionView.denied ||
        _permissionState == _CameraPermissionView.permanentlyDenied) {
      final isPermanent = _permissionState == _CameraPermissionView.permanentlyDenied;
      return Container(
        width: double.infinity,
        color: AppColors.ink,
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.camera_alt_outlined, color: Colors.white70, size: 42),
            const SizedBox(height: 8),
            Text(
              isPermanent
                  ? 'Izin kamera ditolak/dibatasi di Pengaturan HP.\nBuka Pengaturan → Izin → Kamera → Izinkan saat aplikasi digunakan.'
                  : 'Aplikasi memerlukan izin kamera untuk memindai barcode kemasan.',
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white, fontSize: 13),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                if (!isPermanent)
                  FilledButton.icon(
                    key: const Key('request-camera-permission-btn'),
                    onPressed: () => _ensureCameraPermission(requestIfNeeded: true),
                    icon: const Icon(Icons.lock_open),
                    label: const Text('Izinkan Kamera'),
                  ),
                FilledButton.tonalIcon(
                  key: const Key('open-app-settings-btn'),
                  onPressed: () => openAppSettings(),
                  icon: const Icon(Icons.settings),
                  label: const Text('Buka Pengaturan HP'),
                ),
                OutlinedButton(
                  style: OutlinedButton.styleFrom(foregroundColor: Colors.white),
                  onPressed: () => _ensureCameraPermission(requestIfNeeded: true),
                  child: const Text('Coba Lagi'),
                ),
              ],
            ),
          ],
        ),
      );
    }

    return SizedBox(
      height: 250,
      width: double.infinity,
      child: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(
            controller: _scannerController,
            onDetect: _handleBarcodeDetected,
            errorBuilder: (context, error) => Container(
              color: AppColors.ink,
              padding: const EdgeInsets.all(18),
              alignment: Alignment.center,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.no_photography_outlined, color: Colors.white70, size: 40),
                  const SizedBox(height: 8),
                  Text(
                    'Kamera gagal aktif (${error.errorCode.name}).\n'
                    '${error.errorDetails?.message ?? 'Pastikan izin kamera diizinkan di Pengaturan HP.'}',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white, fontSize: 12),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    children: [
                      FilledButton.tonal(
                        onPressed: () => openAppSettings(),
                        child: const Text('Buka Pengaturan'),
                      ),
                      OutlinedButton(
                        style: OutlinedButton.styleFrom(foregroundColor: Colors.white),
                        onPressed: () async {
                          await _scannerController?.stop();
                          await _scannerController?.start();
                        },
                        child: const Text('Coba Lagi'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          Center(
            child: Container(
              width: 240,
              height: 140,
              decoration: BoxDecoration(
                border: Border.all(color: AppColors.brand, width: 2.5),
                borderRadius: BorderRadius.circular(14),
              ),
            ),
          ),
          Positioned(
            bottom: 10,
            left: 12,
            right: 12,
            child: Center(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.black54,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  switch (widget.mode) {
                    ScannerMode.priceCheck => 'Arahkan ke barcode untuk lihat harga',
                    ScannerMode.cashier => 'Arahkan ke barcode untuk masuk keranjang',
                    ScannerMode.pickCode => 'Arahkan ke barcode kemasan barang',
                  },
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPriceCheckCard(CodeLookupResult found) {
    final allUnits = _lastFoundProduct?.units ?? const <CachedProductUnit>[];
    return Card(
      key: const Key('scanner-price-check-card'),
      color: AppColors.mintBg,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: AppColors.brand, width: 1.5),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              found.productName,
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            Text(
              'Barcode: ${found.code} · Stok tersedia: ${found.availableBaseQty.toDisplayString()}',
              style: const TextStyle(fontSize: 12, color: AppColors.muted),
            ),
            const Divider(height: 20),
            if (allUnits.isNotEmpty)
              ...allUnits.map((u) {
                final isMatched = u.id == found.productUnitId;
                return Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: isMatched ? Colors.white : Colors.white70,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: isMatched ? AppColors.brandDark : AppColors.line,
                      width: isMatched ? 1.5 : 1,
                    ),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              u.name,
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                            ),
                            Text(
                              '1 ${u.unitSymbol} = ${u.deductionQty.toDisplayString()} dasar',
                              style: const TextStyle(fontSize: 11, color: AppColors.muted),
                            ),
                          ],
                        ),
                      ),
                      Text(
                        PosFormatters.rupiah(u.sellPrice),
                        style: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w900,
                          color: AppColors.forest,
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton.tonal(
                        onPressed: () => _addFoundToCart(found, specificUnit: u),
                        style: FilledButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          minimumSize: Size.zero,
                        ),
                        child: const Text('+ Kasir', style: TextStyle(fontSize: 12)),
                      ),
                    ],
                  ),
                );
              })
            else
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    found.unitName,
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                  ),
                  Text(
                    PosFormatters.rupiah(found.sellPrice),
                    style: const TextStyle(
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                      color: AppColors.forest,
                    ),
                  ),
                ],
              ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () {
                      setState(() {
                        _lastFound = null;
                        _lastFoundProduct = null;
                        _lastScannedCode = null;
                        _statusMessage = null;
                      });
                    },
                    child: const Text('Scan Barang Lain'),
                  ),
                ),
                if (allUnits.isEmpty) ...[
                  const SizedBox(width: 8),
                  Expanded(
                    child: FilledButton(
                      onPressed: () => _addFoundToCart(found),
                      child: const Text('+ Masuk Kasir'),
                    ),
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final connectivity = context.watch<ConnectivityService>();
    final cart = context.watch<CartController>();

    return Scaffold(
      appBar: AppBar(
        title: Text(_appBarTitle),
        actions: [
          if (_scannerController != null && _permissionState == _CameraPermissionView.granted)
            IconButton(
              onPressed: () => _scannerController?.toggleTorch(),
              icon: const Icon(Icons.flash_on),
              tooltip: 'Senter',
            ),
        ],
      ),
      body: Column(
        children: [
          if (connectivity.isOffline)
            Container(
              width: double.infinity,
              color: AppColors.creamBg,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: const Text(
                'Mode Offline: Pemindaian memakai cache lokal.',
                style: TextStyle(fontSize: 12, color: AppColors.warning, fontWeight: FontWeight.w600),
              ),
            ),
          _buildCameraArea(),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Atau Ketik Kode Barcode / QR Manual',
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          key: const Key('manual-code-input'),
                          controller: _manualCodeCtrl,
                          textInputAction: TextInputAction.search,
                          onSubmitted: _lookupCode,
                          decoration: const InputDecoration(
                            hintText: 'Contoh: 8991234567890 atau CMQR-...',
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        key: const Key('manual-code-submit'),
                        onPressed: _lookingUp ? null : () => _lookupCode(_manualCodeCtrl.text),
                        child: _lookingUp
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : Text(widget.mode == ScannerMode.pickCode ? 'Pakai' : 'Cari'),
                      ),
                    ],
                  ),
                  if (_statusMessage != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      key: const Key('scanner-status-message'),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: _isError ? const Color(0xFFFEF2F2) : AppColors.mintBg,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: _isError ? const Color(0xFFFECACA) : AppColors.brand,
                        ),
                      ),
                      child: Text(
                        _statusMessage!,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: _isError ? AppColors.danger : AppColors.forest,
                        ),
                      ),
                    ),
                  ],
                  if (_lastFound != null && widget.mode == ScannerMode.priceCheck) ...[
                    const SizedBox(height: 12),
                    _buildPriceCheckCard(_lastFound!),
                  ] else if (_lastFound != null && widget.mode == ScannerMode.cashier) ...[
                    const SizedBox(height: 12),
                    Card(
                      child: ListTile(
                        title: Text(
                          _lastFound!.productName,
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        subtitle: Text(
                          '${_lastFound!.unitName} · Kode: ${_lastFound!.code} · Stok: ${_lastFound!.availableBaseQty.toDisplayString()}',
                        ),
                        trailing: Text(
                          PosFormatters.rupiah(_lastFound!.sellPrice),
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            color: AppColors.brandDark,
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (widget.mode != ScannerMode.pickCode && cart.items.isNotEmpty)
            SafeArea(
              top: false,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                decoration: const BoxDecoration(
                  color: Colors.white,
                  border: Border(top: BorderSide(color: AppColors.line)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${cart.items.length} item di keranjang',
                            style: const TextStyle(fontSize: 12, color: AppColors.muted),
                          ),
                          Text(
                            PosFormatters.rupiah(cart.estimatedTotalAmount),
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: AppColors.forest,
                            ),
                          ),
                        ],
                      ),
                    ),
                    FilledButton.icon(
                      onPressed: () {
                        Navigator.of(context).pop();
                        widget.onGoToCart?.call();
                      },
                      icon: const Icon(Icons.shopping_cart_checkout),
                      label: const Text('Lihat Keranjang'),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
