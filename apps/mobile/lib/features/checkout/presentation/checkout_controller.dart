import 'package:flutter/foundation.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../cart/presentation/cart_controller.dart';
import '../data/checkout_repository.dart';
import '../domain/checkout_models.dart';

/// Mengelola eksekusi checkout final online, validasi single/split payment,
/// dan pemulihan pending checkout pasca-timeout atau restart aplikasi.
class CheckoutController extends ChangeNotifier {
  CheckoutController({
    required this._checkoutRepository,
    required this._cartController,
    required this._connectivity,
  });

  final CheckoutRepository _checkoutRepository;
  final CartController _cartController;
  final ConnectivityService _connectivity;

  bool _submitting = false;
  PendingCheckoutRecord? _pendingCheckout;
  String? _errorMessage;
  CompletedSaleResult? _lastCompletedSale;

  bool get isSubmitting => _submitting;
  PendingCheckoutRecord? get pendingCheckout => _pendingCheckout;
  bool get hasPendingCheckout => _pendingCheckout != null;
  String? get errorMessage => _errorMessage;
  CompletedSaleResult? get lastCompletedSale => _lastCompletedSale;

  Future<void> loadPendingCheckout() async {
    _pendingCheckout = await _checkoutRepository.getActivePendingCheckout();
    notifyListeners();
  }

  /// Menjalankan checkout final online.
  /// - Menolak tegas bila perangkat offline.
  /// - Menolak mengirim transaksi baru bila masih ada pending checkout belum tuntas.
  /// - Mempersistenkan `Idempotency-Key` sebelum mengirim request.
  Future<CompletedSaleResult?> submitCheckout({
    required List<CheckoutPaymentInput> payments,
    String? note,
  }) async {
    if (_submitting) return null;

    if (_connectivity.isOffline) {
      _errorMessage =
          'Anda sedang offline. Keranjang dapat disimpan sebagai draft lokal, tetapi transaksi tidak dapat diselesaikan sampai koneksi kembali.';
      notifyListeners();
      return null;
    }

    if (_cartController.isEmpty) {
      _errorMessage = 'Keranjang masih kosong.';
      notifyListeners();
      return null;
    }

    if (payments.isEmpty) {
      _errorMessage = 'Pilih minimal satu metode pembayaran.';
      notifyListeners();
      return null;
    }

    final totalDue = _cartController.lastValidation?.totalAmount ?? _cartController.estimatedTotalAmount;
    final paidSum = payments.fold<int>(0, (sum, p) => sum + p.amount);
    if (paidSum != totalDue) {
      _errorMessage = 'Total pembayaran harus sama persis dengan total tagihan.';
      notifyListeners();
      return null;
    }

    for (final p in payments) {
      if (p.method == 'CASH') {
        if (p.tenderedAmount == null || p.tenderedAmount! < p.amount) {
          _errorMessage = 'Uang tunai diterima tidak boleh kurang dari nominal pembayaran tunai.';
          notifyListeners();
          return null;
        }
      }
    }

    _submitting = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final payload = <String, dynamic>{
        'items': _cartController.items
            .map((e) => e.toApiItemDto(includeExpectedPrice: true))
            .toList(),
        'payments': payments.map((p) => p.toApiDto()).toList(),
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      };

      final pending = await _checkoutRepository.createOrReusePendingCheckout(
        payload: payload,
        totalAmount: totalDue,
      );
      _pendingCheckout = pending;
      notifyListeners();

      final result = await _checkoutRepository.executePendingCheckout(pending);
      _pendingCheckout = null;
      _lastCompletedSale = result;
      await _cartController.clearCart();
      return result;
    } on ApiException catch (e) {
      _pendingCheckout = await _checkoutRepository.getActivePendingCheckout();
      _errorMessage = e.userMessage;
      return null;
    } catch (e) {
      _pendingCheckout = await _checkoutRepository.getActivePendingCheckout();
      _errorMessage = 'Checkout gagal: $e';
      return null;
    } finally {
      _submitting = false;
      notifyListeners();
    }
  }

  /// Mengirim ulang checkout pending dengan `Idempotency-Key` dan payload IDENTIK.
  Future<CompletedSaleResult?> retryPendingCheckout() async {
    if (_submitting) return null;
    final pending = _pendingCheckout ?? await _checkoutRepository.getActivePendingCheckout();
    if (pending == null) return null;

    if (_connectivity.isOffline) {
      _errorMessage = 'Menunggu koneksi internet untuk memulihkan transaksi pending.';
      notifyListeners();
      return null;
    }

    _submitting = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final result = await _checkoutRepository.executePendingCheckout(pending);
      _pendingCheckout = null;
      _lastCompletedSale = result;
      await _cartController.clearCart();
      return result;
    } on ApiException catch (e) {
      _pendingCheckout = await _checkoutRepository.getActivePendingCheckout();
      _errorMessage = e.userMessage;
      return null;
    } finally {
      _submitting = false;
      notifyListeners();
    }
  }

  Future<void> discardPendingCheckout() async {
    final pending = _pendingCheckout;
    if (pending == null) return;
    await _checkoutRepository.clearPendingCheckout(pending.idempotencyKey);
    _pendingCheckout = null;
    _errorMessage = null;
    notifyListeners();
  }
}
