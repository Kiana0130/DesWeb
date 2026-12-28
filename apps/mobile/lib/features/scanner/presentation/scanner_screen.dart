import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/decimal_qty.dart';
import '../../../core/utils/formatters.dart';
import '../../cart/presentation/cart_controller.dart';
import '../../catalog/data/catalog_repository.dart';
import '../../catalog/domain/catalog_models.dart';

/// Scanner kamera Barcode Pabrik & QR Internal dengan debounce anti-double-scan,
/// fallback input kode manual bila izin kamera ditolak, serta dukungan lookup online & cache offline.
class ScannerScreen extends StatefulWidget {
  const ScannerScreen({super.key, this.enableCamera = true});

  final bool enableCamera;

  @override
  State<ScannerScreen> createState() => _ScannerScreenState();
}

class _ScannerScreenState extends State<ScannerScreen> {
  MobileScannerController? _scannerController;
  final TextEditingController _manualCodeCtrl = TextEditingController();

  bool _lookingUp = false;
  String? _lastScannedCode;
  DateTime? _lastScanAt;
  CodeLookupResult? _lastFound;
  String? _statusMessage;
  bool _isError = false;

  @override
  void initState() {
    super.initState();
    if (widget.enableCamera) {
      _scannerController = MobileScannerController(
        detectionSpeed: DetectionSpeed.normal,
        facing: CameraFacing.back,
      );
    }
  }

  @override
  void dispose() {
    _scannerController?.dispose();
    _manualCodeCtrl.dispose();
    super.dispose();
  }

  Future<void> _handleBarcodeDetected(BarcodeCapture capture) async {
    for (final barcode in capture.barcodes) {
      final raw = barcode.rawValue?.trim();
      if (raw == null || raw.isEmpty) continue;

      final now = DateTime.now();
      if (_lastScannedCode == raw &&
          _lastScanAt != null &&
          now.difference(_lastScanAt!) < const Duration(milliseconds: 1800)) {
        return; // Cegah satu barcode terbaca berulang dalam satu pemindaian
      }
      _lastScannedCode = raw;
      _lastScanAt = now;
      await _lookupAndAdd(raw);
      return;
    }
  }

  Future<void> _lookupAndAdd(String rawCode) async {
    final code = rawCode.trim();
    if (code.isEmpty || _lookingUp) return;

    setState(() {
      _lookingUp = true;
      _statusMessage = null;
      _isError = false;
      _lastFound = null;
    });

    try {
      final connectivity = context.read<ConnectivityService>();
      final catalogRepo = context.read<CatalogRepository>();
      final result = await catalogRepo.lookupByCode(code, isOnline: connectivity.isOnline);

      if (!mounted) return;
      if (result == null) {
        setState(() {
          _isError = true;
          _statusMessage = 'Kode "$code" tidak ditemukan atau sudah tidak aktif.';
        });
        return;
      }

      setState(() => _lastFound = result);

      final cart = context.read<CartController>();
      final err = await cart.addOrIncrementItem(
        productUnitId: result.productUnitId,
        productId: result.productId,
        productName: result.productName,
        unitName: result.unitName,
        unitSymbol: result.unitSymbol,
        qty: DecimalQty.one,
        defaultUnitPrice: result.sellPrice,
        allowFractionalQty: result.allowFractionalQty,
        codeScanned: result.code,
      );

      if (!mounted) return;
      if (err != null) {
        setState(() {
          _isError = true;
          _statusMessage = err;
        });
      } else {
        setState(() {
          _isError = false;
          _statusMessage = result.fromCache
              ? 'Masuk draft dari cache offline: ${result.productName} (${result.unitName}). Perlu validasi saat online.'
              : 'Ditambahkan: ${result.productName} (${result.unitName}) · ${PosFormatters.rupiah(result.sellPrice)}';
        });
      }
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

  @override
  Widget build(BuildContext context) {
    final connectivity = context.watch<ConnectivityService>();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Scan Barcode / QR'),
        actions: [
          if (_scannerController != null)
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
                'Mode Offline: Pemindaian memakai cache SQLite terakhir dan perlu validasi server saat online.',
                style: TextStyle(fontSize: 12, color: AppColors.warning, fontWeight: FontWeight.w600),
              ),
            ),
          if (widget.enableCamera && _scannerController != null)
            SizedBox(
              height: 250,
              width: double.infinity,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  MobileScanner(
                    controller: _scannerController,
                    onDetect: _handleBarcodeDetected,
                    errorBuilder: (context, error, child) => Container(
                      color: AppColors.ink,
                      padding: const EdgeInsets.all(20),
                      alignment: Alignment.center,
                      child: const Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.no_photography_outlined, color: Colors.white70, size: 42),
                          SizedBox(height: 8),
                          Text(
                            'Izin kamera tidak tersedia atau kamera tidak ditemukan.\nGunakan input kode manual di bawah.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Colors.white, fontSize: 13),
                          ),
                        ],
                      ),
                    ),
                  ),
                  Center(
                    child: Container(
                      width: 220,
                      height: 140,
                      decoration: BoxDecoration(
                        border: Border.all(color: AppColors.brand, width: 2.5),
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Input Kode Barcode / QR Manual',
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
                          onSubmitted: _lookupAndAdd,
                          decoration: const InputDecoration(
                            hintText: 'Contoh: 8991234567890 atau CMQR-...',
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        key: const Key('manual-code-submit'),
                        onPressed: _lookingUp ? null : () => _lookupAndAdd(_manualCodeCtrl.text),
                        child: _lookingUp
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Text('Cari'),
                      ),
                    ],
                  ),
                  if (_statusMessage != null) ...[
                    const SizedBox(height: 14),
                    Container(
                      key: const Key('scanner-status-message'),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: _isError ? AppColors.dangerBg : AppColors.mintSoft,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: _isError ? AppColors.danger : AppColors.brand,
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
                  if (_lastFound != null) ...[
                    const SizedBox(height: 12),
                    Card(
                      child: ListTile(
                        title: Text(
                          '${_lastFound!.productName} (${_lastFound!.unitName})',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        subtitle: Text(
                          'Kode ${_lastFound!.code} (${_lastFound!.codeType}) · '
                          '${PosFormatters.rupiah(_lastFound!.sellPrice)}'
                          '${_lastFound!.fromCache ? ' · [Cache Offline]' : ''}',
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
