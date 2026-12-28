import '../../../core/utils/decimal_qty.dart';
import '../../../core/utils/formatters.dart';

class ReceiptStoreInfo {
  const ReceiptStoreInfo({
    required this.storeName,
    this.address,
    this.phone,
    this.receiptHeader,
    this.receiptFooter,
    required this.timezone,
  });

  factory ReceiptStoreInfo.fromJson(Map<String, dynamic> json) => ReceiptStoreInfo(
        storeName: json['storeName']?.toString() ?? 'Cahaya Maspul',
        address: json['address']?.toString(),
        phone: json['phone']?.toString(),
        receiptHeader: json['receiptHeader']?.toString(),
        receiptFooter: json['receiptFooter']?.toString(),
        timezone: json['timezone']?.toString() ?? 'Asia/Makassar',
      );

  final String storeName;
  final String? address;
  final String? phone;
  final String? receiptHeader;
  final String? receiptFooter;
  final String timezone;
}

class ReceiptSaleInfo {
  const ReceiptSaleInfo({
    required this.id,
    required this.receiptNumber,
    required this.cashierId,
    required this.deviceId,
    required this.status,
    required this.paymentStatus,
    required this.subtotalAmount,
    required this.discountOverrideTotal,
    required this.totalAmount,
    this.note,
    required this.completedAt,
  });

  factory ReceiptSaleInfo.fromJson(Map<String, dynamic> json) => ReceiptSaleInfo(
        id: json['id']?.toString() ?? '',
        receiptNumber: json['receiptNumber']?.toString() ?? '',
        cashierId: json['cashierId']?.toString() ?? '',
        deviceId: json['deviceId']?.toString() ?? '',
        status: json['status']?.toString() ?? 'COMPLETED',
        paymentStatus: json['paymentStatus']?.toString() ?? 'paid',
        subtotalAmount: (json['subtotalAmount'] as num?)?.toInt() ?? 0,
        discountOverrideTotal: (json['discountOverrideTotal'] as num?)?.toInt() ?? 0,
        totalAmount: (json['totalAmount'] as num?)?.toInt() ?? 0,
        note: json['note']?.toString(),
        completedAt: json['completedAt']?.toString() ?? json['createdAt']?.toString() ?? '',
      );

  final String id;
  final String receiptNumber;
  final String cashierId;
  final String deviceId;
  final String status;
  final String paymentStatus;
  final int subtotalAmount;
  final int discountOverrideTotal;
  final int totalAmount;
  final String? note;
  final String completedAt;
}

class ReceiptLineItem {
  const ReceiptLineItem({
    required this.id,
    required this.productNameSnapshot,
    required this.unitNameSnapshot,
    required this.qty,
    required this.defaultUnitPrice,
    required this.finalUnitPrice,
    required this.isPriceOverridden,
    required this.lineSubtotal,
  });

  factory ReceiptLineItem.fromJson(Map<String, dynamic> json) => ReceiptLineItem(
        id: json['id']?.toString() ?? '',
        productNameSnapshot: json['productNameSnapshot']?.toString() ?? '',
        unitNameSnapshot: json['unitNameSnapshot']?.toString() ?? '',
        qty: DecimalQty.parseOrZero(json['qty']?.toString()),
        defaultUnitPrice: (json['defaultUnitPrice'] as num?)?.toInt() ?? 0,
        finalUnitPrice: (json['finalUnitPrice'] as num?)?.toInt() ?? 0,
        isPriceOverridden: json['isPriceOverridden'] == true,
        lineSubtotal: (json['lineSubtotal'] as num?)?.toInt() ?? 0,
      );

  final String id;
  final String productNameSnapshot;
  final String unitNameSnapshot;
  final DecimalQty qty;
  final int defaultUnitPrice;
  final int finalUnitPrice;
  final bool isPriceOverridden;
  final int lineSubtotal;
}

class ReceiptPaymentLine {
  const ReceiptPaymentLine({
    required this.id,
    required this.direction,
    required this.method,
    required this.status,
    required this.amount,
    this.tenderedAmount,
    this.changeAmount,
    this.externalReference,
  });

  factory ReceiptPaymentLine.fromJson(Map<String, dynamic> json) => ReceiptPaymentLine(
        id: json['id']?.toString() ?? '',
        direction: json['direction']?.toString() ?? 'IN',
        method: json['method']?.toString() ?? 'CASH',
        status: json['status']?.toString() ?? 'COMPLETED',
        amount: (json['amount'] as num?)?.toInt() ?? 0,
        tenderedAmount: (json['tenderedAmount'] as num?)?.toInt(),
        changeAmount: (json['changeAmount'] as num?)?.toInt(),
        externalReference: json['externalReference']?.toString(),
      );

  final String id;
  final String direction;
  final String method;
  final String status;
  final int amount;
  final int? tenderedAmount;
  final int? changeAmount;
  final String? externalReference;
}

class DigitalReceipt {
  const DigitalReceipt({
    required this.store,
    required this.sale,
    required this.items,
    required this.payments,
  });

  factory DigitalReceipt.fromJson(Map<String, dynamic> json) => DigitalReceipt(
        store: ReceiptStoreInfo.fromJson(json['store'] as Map<String, dynamic>? ?? const {}),
        sale: ReceiptSaleInfo.fromJson(json['sale'] as Map<String, dynamic>? ?? const {}),
        items: (json['items'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ReceiptLineItem.fromJson)
            .toList(),
        payments: (json['payments'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ReceiptPaymentLine.fromJson)
            .toList(),
      );

  final ReceiptStoreInfo store;
  final ReceiptSaleInfo sale;
  final List<ReceiptLineItem> items;
  final List<ReceiptPaymentLine> payments;

  /// Format teks struk digital (WITA) untuk disalin/dibagikan (tanpa printer thermal di Fase 4).
  String toShareableText({String? cashierName}) {
    final buf = StringBuffer()
      ..writeln(store.storeName.toUpperCase());
    if (store.address != null && store.address!.isNotEmpty) {
      buf.writeln(store.address);
    }
    if (store.phone != null && store.phone!.isNotEmpty) {
      buf.writeln('Telp: ${store.phone}');
    }
    buf
      ..writeln('--------------------------------')
      ..writeln('No. Struk : ${sale.receiptNumber}')
      ..writeln('Waktu     : ${PosFormatters.witaDateTime(sale.completedAt)}');
    if (cashierName != null && cashierName.isNotEmpty) {
      buf.writeln('Kasir     : $cashierName');
    }
    buf.writeln('--------------------------------');

    for (final it in items) {
      buf
        ..writeln('${it.productNameSnapshot} (${it.unitNameSnapshot})')
        ..writeln(
          '  ${it.qty.toDisplayString()} x ${PosFormatters.rupiah(it.finalUnitPrice)} = ${PosFormatters.rupiah(it.lineSubtotal)}',
        );
    }

    buf
      ..writeln('--------------------------------')
      ..writeln('Total     : ${PosFormatters.rupiah(sale.totalAmount)}');

    for (final p in payments) {
      final prefix = p.direction == 'OUT' ? 'Refund ' : '';
      buf.writeln(
        '$prefix${PosFormatters.paymentMethodLabel(p.method)}: ${PosFormatters.rupiah(p.amount)}',
      );
      if (p.tenderedAmount != null) {
        buf.writeln('  Diterima : ${PosFormatters.rupiah(p.tenderedAmount!)}');
      }
      if (p.changeAmount != null && p.changeAmount! > 0) {
        buf.writeln('  Kembali  : ${PosFormatters.rupiah(p.changeAmount!)}');
      }
    }

    if (store.receiptFooter != null && store.receiptFooter!.isNotEmpty) {
      buf
        ..writeln('--------------------------------')
        ..writeln(store.receiptFooter);
    }
    return buf.toString().trim();
  }
}

