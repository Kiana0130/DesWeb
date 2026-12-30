enum ShoppingSourceChannel {
  bengalon('BENGALON', 'Bengalon'),
  sangatta('SANGATTA', 'Sangatta'),
  salesAgent('SALES_AGENT', 'Sales / Agen'),
  other('OTHER', 'Lainnya');

  const ShoppingSourceChannel(this.apiValue, this.label);

  final String apiValue;
  final String label;

  static ShoppingSourceChannel fromApi(String? raw) {
    final norm = (raw ?? '').trim().toUpperCase();
    for (final v in ShoppingSourceChannel.values) {
      if (v.apiValue == norm) return v;
    }
    return ShoppingSourceChannel.bengalon;
  }
}

class ShoppingNoteItem {
  const ShoppingNoteItem({
    required this.id,
    this.productId,
    required this.itemName,
    required this.qtyLabel,
    required this.sourceChannel,
    this.supplierOrNote,
    required this.isBought,
    required this.createdByName,
    this.checkedByName,
    this.pendingSync = false,
    required this.updatedAt,
  });

  factory ShoppingNoteItem.fromApi(Map<String, dynamic> json) {
    return ShoppingNoteItem(
      id: json['id'].toString(),
      productId: json['productId']?.toString(),
      itemName: json['itemName']?.toString() ?? '',
      qtyLabel: json['qtyLabel']?.toString() ?? '',
      sourceChannel: ShoppingSourceChannel.fromApi(json['sourceChannel']?.toString()),
      supplierOrNote: json['supplierOrNote']?.toString(),
      isBought: json['isBought'] == true,
      createdByName: json['createdByName']?.toString() ?? 'Keluarga',
      checkedByName: json['checkedByName']?.toString(),
      pendingSync: false,
      updatedAt: json['updatedAt']?.toString() ?? DateTime.now().toUtc().toIso8601String(),
    );
  }

  factory ShoppingNoteItem.fromDb(Map<String, Object?> row) {
    return ShoppingNoteItem(
      id: row['id'].toString(),
      productId: row['product_id']?.toString(),
      itemName: row['item_name']?.toString() ?? '',
      qtyLabel: row['qty_label']?.toString() ?? '',
      sourceChannel: ShoppingSourceChannel.fromApi(row['source_channel']?.toString()),
      supplierOrNote: row['supplier_or_note']?.toString(),
      isBought: (row['is_bought'] as num?)?.toInt() == 1,
      createdByName: row['created_by_name']?.toString() ?? 'Keluarga',
      checkedByName: row['checked_by_name']?.toString(),
      pendingSync: (row['pending_sync'] as num?)?.toInt() == 1,
      updatedAt: row['updated_at']?.toString() ?? '',
    );
  }

  final String id;
  final String? productId;
  final String itemName;
  final String qtyLabel;
  final ShoppingSourceChannel sourceChannel;
  final String? supplierOrNote;
  final bool isBought;
  final String createdByName;
  final String? checkedByName;
  final bool pendingSync;
  final String updatedAt;

  Map<String, Object?> toDbRow() => {
    'id': id,
    'product_id': productId,
    'item_name': itemName,
    'qty_label': qtyLabel,
    'source_channel': sourceChannel.apiValue,
    'supplier_or_note': supplierOrNote,
    'is_bought': isBought ? 1 : 0,
    'created_by_name': createdByName,
    'checked_by_name': checkedByName,
    'pending_sync': pendingSync ? 1 : 0,
    'updated_at': updatedAt,
  };
}
