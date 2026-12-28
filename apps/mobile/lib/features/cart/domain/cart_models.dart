import '../../../core/utils/decimal_qty.dart';

/// Satu baris item dalam draft keranjang POS (unik per `productUnitId`).
///
/// Keamanan:
/// - `approvalToken` HANYA berada di memori (`in-memory`) dan TIDAK PERNAH disimpan
///   ke SQLite agar token sekali pakai tidak mengendap di draft lokal.
class DraftCartItem {
  const DraftCartItem({
    required this.productUnitId,
    required this.productId,
    required this.productName,
    required this.unitName,
    required this.unitSymbol,
    required this.qty,
    required this.defaultUnitPrice,
    required this.allowFractionalQty,
    this.codeScanned,
    this.overridePrice,
    this.overrideReason,
    this.approvalToken,
    this.approvedByName,
  });

  final String productUnitId;
  final String productId;
  final String productName;
  final String unitName;
  final String unitSymbol;
  final DecimalQty qty;
  final int defaultUnitPrice;
  final bool allowFractionalQty;
  final String? codeScanned;
  final int? overridePrice;
  final String? overrideReason;

  /// Hanya di memori (transient, tidak pernah dipersistensikan ke SQLite).
  final String? approvalToken;
  final String? approvedByName;

  int get effectiveUnitPrice => overridePrice ?? defaultUnitPrice;
  bool get isPriceOverridden => overridePrice != null && overridePrice != defaultUnitPrice;
  int get defaultLineSubtotal => qty.computeSubtotalIdr(defaultUnitPrice);
  int get lineSubtotal => qty.computeSubtotalIdr(effectiveUnitPrice);
  int get lineDiscountTotal => defaultLineSubtotal - lineSubtotal;
  double get discountPercent =>
      DecimalQty.computeDiscountPercent(defaultUnitPrice, effectiveUnitPrice);

  DraftCartItem copyWith({
    DecimalQty? qty,
    int? defaultUnitPrice,
    String? codeScanned,
    bool clearCodeScanned = false,
    int? overridePrice,
    bool clearOverridePrice = false,
    String? overrideReason,
    bool clearOverrideReason = false,
    String? approvalToken,
    bool clearApprovalToken = false,
    String? approvedByName,
  }) {
    return DraftCartItem(
      productUnitId: productUnitId,
      productId: productId,
      productName: productName,
      unitName: unitName,
      unitSymbol: unitSymbol,
      qty: qty ?? this.qty,
      defaultUnitPrice: defaultUnitPrice ?? this.defaultUnitPrice,
      allowFractionalQty: allowFractionalQty,
      codeScanned: clearCodeScanned ? null : (codeScanned ?? this.codeScanned),
      overridePrice: clearOverridePrice ? null : (overridePrice ?? this.overridePrice),
      overrideReason: clearOverrideReason ? null : (overrideReason ?? this.overrideReason),
      approvalToken: clearApprovalToken ? null : (approvalToken ?? this.approvalToken),
      approvedByName: clearApprovalToken ? null : (approvedByName ?? this.approvedByName),
    );
  }

  /// Payload DTO sesuai `PosCartItemDto` pada backend NestJS.
  Map<String, dynamic> toApiItemDto({bool includeExpectedPrice = true}) {
    final map = <String, dynamic>{
      'productUnitId': productUnitId,
      'qty': qty.toApiString(),
    };
    if (codeScanned != null && codeScanned!.trim().isNotEmpty) {
      map['codeScanned'] = codeScanned!.trim();
    }
    if (includeExpectedPrice) {
      map['expectedDefaultUnitPrice'] = defaultUnitPrice;
    }
    if (isPriceOverridden) {
      map['overridePrice'] = overridePrice;
      if (overrideReason != null && overrideReason!.trim().isNotEmpty) {
        map['overrideReason'] = overrideReason!.trim();
      }
      if (approvalToken != null && approvalToken!.trim().isNotEmpty) {
        map['approvalToken'] = approvalToken!.trim();
      }
    }
    return map;
  }
}

class CartValidationIssue {
  const CartValidationIssue({required this.code, required this.message});

  factory CartValidationIssue.fromJson(Map<String, dynamic> json) => CartValidationIssue(
        code: json['code']?.toString() ?? 'VALIDATION_ERROR',
        message: json['message']?.toString() ?? '',
      );

  final String code;
  final String message;
}

class ServerValidatedCartItem {
  const ServerValidatedCartItem({
    required this.productUnitId,
    this.productName,
    this.unitName,
    required this.valid,
    required this.sufficientStock,
    required this.defaultUnitPrice,
    required this.finalUnitPrice,
    required this.isPriceOverridden,
    required this.requiresOwnerApproval,
    required this.approvalValid,
    required this.lineSubtotal,
    required this.availableBaseQty,
    required this.requiredBaseQty,
    required this.issues,
  });

  factory ServerValidatedCartItem.fromJson(Map<String, dynamic> json) {
    final rawIssues = json['issues'] as List<dynamic>? ?? const [];
    return ServerValidatedCartItem(
      productUnitId: json['productUnitId']?.toString() ?? '',
      productName: json['productName']?.toString(),
      unitName: json['unitName']?.toString(),
      valid: json['valid'] == true,
      sufficientStock: json['sufficientStock'] != false,
      defaultUnitPrice: (json['defaultUnitPrice'] as num?)?.toInt() ?? 0,
      finalUnitPrice: (json['finalUnitPrice'] as num?)?.toInt() ?? 0,
      isPriceOverridden: json['isPriceOverridden'] == true,
      requiresOwnerApproval: json['requiresOwnerApproval'] == true,
      approvalValid: json['approvalValid'] == true,
      lineSubtotal: (json['lineSubtotal'] as num?)?.toInt() ?? 0,
      availableBaseQty: json['availableBaseQty']?.toString() ?? '0.000',
      requiredBaseQty: json['requiredBaseQty']?.toString() ?? '0.000',
      issues: rawIssues
          .whereType<Map<String, dynamic>>()
          .map(CartValidationIssue.fromJson)
          .toList(),
    );
  }

  final String productUnitId;
  final String? productName;
  final String? unitName;
  final bool valid;
  final bool sufficientStock;
  final int defaultUnitPrice;
  final int finalUnitPrice;
  final bool isPriceOverridden;
  final bool requiresOwnerApproval;
  final bool approvalValid;
  final int lineSubtotal;
  final String availableBaseQty;
  final String requiredBaseQty;
  final List<CartValidationIssue> issues;

  bool get hasPriceChanged => issues.any((i) => i.code == 'PRICE_CHANGED');
  bool get needsApproval => requiresOwnerApproval && !approvalValid;
}

class ServerCartValidationResult {
  const ServerCartValidationResult({
    required this.valid,
    required this.maxCashierDiscountPct,
    required this.subtotalAmount,
    required this.discountOverrideTotal,
    required this.totalAmount,
    required this.items,
    required this.validatedAt,
  });

  factory ServerCartValidationResult.fromJson(Map<String, dynamic> json) {
    final rawItems = json['items'] as List<dynamic>? ?? const [];
    return ServerCartValidationResult(
      valid: json['valid'] == true,
      maxCashierDiscountPct: json['maxCashierDiscountPct']?.toString() ?? '5.00',
      subtotalAmount: (json['subtotalAmount'] as num?)?.toInt() ?? 0,
      discountOverrideTotal: (json['discountOverrideTotal'] as num?)?.toInt() ?? 0,
      totalAmount: (json['totalAmount'] as num?)?.toInt() ?? 0,
      items: rawItems
          .whereType<Map<String, dynamic>>()
          .map(ServerValidatedCartItem.fromJson)
          .toList(),
      validatedAt: DateTime.now().toUtc(),
    );
  }

  final bool valid;
  final String maxCashierDiscountPct;
  final int subtotalAmount;
  final int discountOverrideTotal;
  final int totalAmount;
  final List<ServerValidatedCartItem> items;
  final DateTime validatedAt;

  ServerValidatedCartItem? findItem(String productUnitId) {
    for (final it in items) {
      if (it.productUnitId == productUnitId) return it;
    }
    return null;
  }
}

