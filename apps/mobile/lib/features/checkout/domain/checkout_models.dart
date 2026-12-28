class CheckoutPaymentInput {
  const CheckoutPaymentInput({
    required this.method,
    required this.amount,
    this.tenderedAmount,
    this.externalReference,
    this.note,
  });

  final String method; // 'CASH' | 'BANK_TRANSFER' | 'QRIS_MANUAL'
  final int amount;
  final int? tenderedAmount;
  final String? externalReference;
  final String? note;

  int get changeAmount =>
      method == 'CASH' && tenderedAmount != null && tenderedAmount! > amount
          ? tenderedAmount! - amount
          : 0;

  Map<String, dynamic> toApiDto() {
    final map = <String, dynamic>{
      'method': method,
      'amount': amount,
    };
    if (method == 'CASH' && tenderedAmount != null) {
      map['tenderedAmount'] = tenderedAmount;
    }
    if (externalReference != null && externalReference!.trim().isNotEmpty) {
      map['externalReference'] = externalReference!.trim();
    }
    if (note != null && note!.trim().isNotEmpty) {
      map['note'] = note!.trim();
    }
    return map;
  }
}

class PendingCheckoutRecord {
  const PendingCheckoutRecord({
    required this.idempotencyKey,
    required this.payloadJson,
    required this.payloadFingerprint,
    required this.totalAmount,
    required this.status,
    required this.createdAt,
    this.lastAttemptAt,
    this.lastError,
  });

  factory PendingCheckoutRecord.fromDb(Map<String, Object?> row) => PendingCheckoutRecord(
        idempotencyKey: row['idempotency_key'].toString(),
        payloadJson: row['payload_json'].toString(),
        payloadFingerprint: row['payload_fingerprint'].toString(),
        totalAmount: (row['total_amount'] as num?)?.toInt() ?? 0,
        status: row['status'].toString(),
        createdAt: row['created_at'].toString(),
        lastAttemptAt: row['last_attempt_at']?.toString(),
        lastError: row['last_error']?.toString(),
      );

  final String idempotencyKey;
  final String payloadJson;
  final String payloadFingerprint;
  final int totalAmount;
  final String status;
  final String createdAt;
  final String? lastAttemptAt;
  final String? lastError;
}

class CompletedSaleResult {
  const CompletedSaleResult({
    required this.saleId,
    required this.receiptNumber,
    required this.status,
    required this.paymentStatus,
    required this.totalAmount,
    required this.idempotentReplayed,
    required this.rawSale,
    required this.rawItems,
    required this.rawPayments,
  });

  factory CompletedSaleResult.fromApiResponse(
    Map<String, dynamic> data, {
    required bool idempotentReplayed,
  }) {
    final sale = data['sale'] as Map<String, dynamic>? ?? const {};
    final items = (data['items'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final payments = (data['payments'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();

    return CompletedSaleResult(
      saleId: sale['id']?.toString() ?? '',
      receiptNumber: sale['receiptNumber']?.toString() ?? '',
      status: sale['status']?.toString() ?? 'COMPLETED',
      paymentStatus: sale['paymentStatus']?.toString() ?? 'paid',
      totalAmount: (sale['totalAmount'] as num?)?.toInt() ?? 0,
      idempotentReplayed: idempotentReplayed,
      rawSale: sale,
      rawItems: items,
      rawPayments: payments,
    );
  }

  final String saleId;
  final String receiptNumber;
  final String status;
  final String paymentStatus;
  final int totalAmount;
  final bool idempotentReplayed;
  final Map<String, dynamic> rawSale;
  final List<Map<String, dynamic>> rawItems;
  final List<Map<String, dynamic>> rawPayments;
}

