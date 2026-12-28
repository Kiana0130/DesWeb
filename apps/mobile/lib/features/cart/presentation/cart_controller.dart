import 'package:flutter/foundation.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/utils/decimal_qty.dart';
import '../data/cart_repository.dart';
import '../domain/cart_models.dart';

/// Mengelola draft keranjang multi-item & multi-satuan serta validasi server.
///
/// Aturan keamanan & konsistensi:
/// - Kunci item adalah `productUnitId`.
/// - Kuantitas memakai `DecimalQty` (integer milli-units) dan uang memakai integer Rupiah.
/// - Perubahan kuantitas / harga target otomatis membuang `approvalToken` item terkait.
/// - `approvalToken` HANYA berada di memori, tidak pernah disimpan ke SQLite.
class CartController extends ChangeNotifier {
  CartController({required this._cartRepository});

  final CartRepository _cartRepository;

  final List<DraftCartItem> _items = [];
  ServerCartValidationResult? _lastValidation;
  bool _validating = false;
  String? _validationError;
  bool _isDirtySinceValidation = true;

  List<DraftCartItem> get items => List.unmodifiable(_items);
  bool get isEmpty => _items.isEmpty;
  int get lineCount => _items.length;
  bool get isValidating => _validating;
  String? get validationError => _validationError;
  ServerCartValidationResult? get lastValidation => _lastValidation;

  /// True apabila draft lokal belum divalidasi atau telah diubah setelah validasi terakhir.
  bool get isDraftUnvalidated => _isDirtySinceValidation || _lastValidation == null;

  int get subtotalDefaultAmount =>
      _items.fold<int>(0, (sum, item) => sum + item.defaultLineSubtotal);

  int get discountOverrideTotal =>
      _items.fold<int>(0, (sum, item) => sum + item.lineDiscountTotal);

  int get estimatedTotalAmount => _items.fold<int>(0, (sum, item) => sum + item.lineSubtotal);

  Future<void> loadDraft() async {
    final loaded = await _cartRepository.loadDraftItems();
    _items
      ..clear()
      ..addAll(loaded);
    _lastValidation = null;
    _isDirtySinceValidation = true;
    notifyListeners();
  }

  /// Menambahkan atau menggabungkan item berdasarkan `productUnitId`.
  /// Mengembalikan pesan error bila kuantitas tidak valid / pecahan ditolak.
  Future<String?> addOrIncrementItem({
    required String productUnitId,
    required String productId,
    required String productName,
    required String unitName,
    required String unitSymbol,
    required DecimalQty qty,
    required int defaultUnitPrice,
    required bool allowFractionalQty,
    String? codeScanned,
  }) async {
    if (!qty.isPositive) {
      return 'Kuantitas harus lebih besar dari 0.';
    }
    if (!allowFractionalQty && !qty.isWhole) {
      return 'Satuan "$unitName" hanya mengizinkan kuantitas bilangan bulat.';
    }

    final idx = _items.indexWhere((e) => e.productUnitId == productUnitId);
    final DraftCartItem updated;
    if (idx >= 0) {
      final existing = _items[idx];
      updated = existing.copyWith(
        qty: existing.qty + qty,
        defaultUnitPrice: defaultUnitPrice,
        codeScanned: codeScanned ?? existing.codeScanned,
        // Buang token approval lama bila kuantitas/konteks berubah
        clearApprovalToken: true,
      );
      _items[idx] = updated;
    } else {
      updated = DraftCartItem(
        productUnitId: productUnitId,
        productId: productId,
        productName: productName,
        unitName: unitName,
        unitSymbol: unitSymbol,
        qty: qty,
        defaultUnitPrice: defaultUnitPrice,
        allowFractionalQty: allowFractionalQty,
        codeScanned: codeScanned,
      );
      _items.add(updated);
    }

    await _cartRepository.upsertDraftItem(updated);
    _markDirty();
    return null;
  }

  Future<String?> updateQuantity(String productUnitId, DecimalQty newQty) async {
    final idx = _items.indexWhere((e) => e.productUnitId == productUnitId);
    if (idx < 0) return 'Item tidak ditemukan di keranjang.';

    final existing = _items[idx];
    if (!newQty.isPositive) {
      await removeItem(productUnitId);
      return null;
    }
    if (!existing.allowFractionalQty && !newQty.isWhole) {
      return 'Satuan "${existing.unitName}" tidak mendukung kuantitas pecahan.';
    }

    final updated = existing.copyWith(qty: newQty, clearApprovalToken: true);
    _items[idx] = updated;
    await _cartRepository.upsertDraftItem(updated);
    _markDirty();
    return null;
  }

  Future<String?> setPriceOverride({
    required String productUnitId,
    required int? overridePrice,
    required String? reason,
  }) async {
    final idx = _items.indexWhere((e) => e.productUnitId == productUnitId);
    if (idx < 0) return 'Item tidak ditemukan.';

    final existing = _items[idx];
    if (overridePrice == null || overridePrice == existing.defaultUnitPrice) {
      final cleared = existing.copyWith(
        clearOverridePrice: true,
        clearOverrideReason: true,
        clearApprovalToken: true,
      );
      _items[idx] = cleared;
      await _cartRepository.upsertDraftItem(cleared);
      _markDirty();
      return null;
    }

    if (overridePrice <= 0) {
      return 'Harga khusus harus lebih besar dari Rp0.';
    }
    if (reason == null || reason.trim().isEmpty) {
      return 'Alasan perubahan harga wajib diisi.';
    }

    // Selalu buang token lama saat harga target diubah!
    final updated = existing.copyWith(
      overridePrice: overridePrice,
      overrideReason: reason.trim(),
      clearApprovalToken: true,
    );
    _items[idx] = updated;
    await _cartRepository.upsertDraftItem(updated);
    _markDirty();
    return null;
  }

  /// Menyimpan `approvalToken` hasil `POST /auth/owner-approval` HANYA di memori
  /// jika konteks `productUnitId` dan `finalUnitPrice` masih cocok 100%.
  bool attachApprovalToken({
    required String productUnitId,
    required int expectedFinalUnitPrice,
    required String approvalToken,
    required String approverFullName,
  }) {
    final idx = _items.indexWhere((e) => e.productUnitId == productUnitId);
    if (idx < 0) return false;
    final item = _items[idx];
    if (item.effectiveUnitPrice != expectedFinalUnitPrice) {
      return false;
    }
    _items[idx] = item.copyWith(
      approvalToken: approvalToken,
      approvedByName: approverFullName,
    );
    _isDirtySinceValidation = true;
    notifyListeners();
    return true;
  }

  /// Menerima harga jual baku terbaru dari hasil validasi server (`PRICE_CHANGED`).
  Future<void> acceptServerDefaultPrice(String productUnitId, int serverSellPrice) async {
    final idx = _items.indexWhere((e) => e.productUnitId == productUnitId);
    if (idx < 0) return;
    final updated = _items[idx].copyWith(
      defaultUnitPrice: serverSellPrice,
      clearApprovalToken: true,
    );
    _items[idx] = updated;
    await _cartRepository.upsertDraftItem(updated);
    _markDirty();
  }

  Future<void> removeItem(String productUnitId) async {
    _items.removeWhere((e) => e.productUnitId == productUnitId);
    await _cartRepository.removeDraftItem(productUnitId);
    _markDirty();
  }

  Future<void> clearCart() async {
    _items.clear();
    await _cartRepository.clearDraft();
    _lastValidation = null;
    _validationError = null;
    _isDirtySinceValidation = true;
    notifyListeners();
  }

  Future<ServerCartValidationResult?> validateWithServer() async {
    if (_items.isEmpty) {
      _lastValidation = null;
      _validationError = null;
      notifyListeners();
      return null;
    }

    _validating = true;
    _validationError = null;
    notifyListeners();

    try {
      final result = await _cartRepository.validateCartOnServer(_items);
      _lastValidation = result;
      _isDirtySinceValidation = false;
      return result;
    } on ApiException catch (e) {
      _validationError = e.userMessage;
      return null;
    } catch (e) {
      _validationError = 'Gagal memvalidasi keranjang ke server: $e';
      return null;
    } finally {
      _validating = false;
      notifyListeners();
    }
  }

  void _markDirty() {
    _isDirtySinceValidation = true;
    _validationError = null;
    notifyListeners();
  }
}
