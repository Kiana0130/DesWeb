import '../../../core/utils/decimal_qty.dart';

class CachedCategory {
  const CachedCategory({
    required this.id,
    required this.name,
    required this.slug,
    this.icon,
    required this.sortOrder,
    required this.isActive,
    required this.updatedAt,
  });

  factory CachedCategory.fromDb(Map<String, Object?> row) => CachedCategory(
        id: row['id'].toString(),
        name: row['name'].toString(),
        slug: row['slug'].toString(),
        icon: row['icon']?.toString(),
        sortOrder: (row['sort_order'] as num?)?.toInt() ?? 0,
        isActive: (row['is_active'] as num?)?.toInt() == 1,
        updatedAt: row['updated_at'].toString(),
      );

  final String id;
  final String name;
  final String slug;
  final String? icon;
  final int sortOrder;
  final bool isActive;
  final String updatedAt;
}

class CachedProductUnit {
  const CachedProductUnit({
    required this.id,
    required this.productId,
    required this.stockPoolId,
    required this.name,
    required this.unitSymbol,
    required this.deductionQty,
    required this.sellPrice,
    this.originalPrice,
    required this.allowFractionalQty,
    required this.isActive,
    required this.cachedAvailableBaseQty,
    required this.updatedAt,
  });

  final String id;
  final String productId;
  final String stockPoolId;
  final String name;
  final String unitSymbol;
  final DecimalQty deductionQty;
  final int sellPrice;
  final int? originalPrice;
  final bool allowFractionalQty;
  final bool isActive;
  final DecimalQty cachedAvailableBaseQty;
  final String updatedAt;
}

class ProductWithUnits {
  const ProductWithUnits({
    required this.id,
    this.sku,
    required this.name,
    required this.slug,
    required this.categoryId,
    this.categoryName,
    this.description,
    this.imageUrl,
    required this.stockMode,
    required this.isActive,
    required this.units,
    required this.updatedAt,
  });

  final String id;
  final String? sku;
  final String name;
  final String slug;
  final String categoryId;
  final String? categoryName;
  final String? description;
  final String? imageUrl;
  final String stockMode;
  final bool isActive;
  final List<CachedProductUnit> units;
  final String updatedAt;

  CachedProductUnit? get primaryUnit => units.isEmpty ? null : units.first;
}

class CodeLookupResult {
  const CodeLookupResult({
    required this.code,
    required this.codeType,
    required this.productUnitId,
    required this.productId,
    required this.productName,
    this.productSku,
    required this.unitName,
    required this.unitSymbol,
    required this.deductionQty,
    required this.sellPrice,
    this.originalPrice,
    required this.allowFractionalQty,
    required this.availableBaseQty,
    required this.inStock,
    required this.fromCache,
  });

  factory CodeLookupResult.fromOnlineJson(Map<String, dynamic> json) {
    return CodeLookupResult(
      code: json['code']?.toString() ?? '',
      codeType: json['codeType']?.toString() ?? 'FACTORY_BARCODE',
      productUnitId: json['productUnitId']?.toString() ?? '',
      productId: json['productId']?.toString() ?? '',
      productName: json['productName']?.toString() ?? '',
      productSku: json['productSku']?.toString(),
      unitName: json['unitName']?.toString() ?? '',
      unitSymbol: json['unitSymbol']?.toString() ?? '',
      deductionQty: DecimalQty.parseOrZero(json['deductionQty']?.toString()),
      sellPrice: (json['sellPrice'] as num?)?.toInt() ?? 0,
      originalPrice: (json['originalPrice'] as num?)?.toInt(),
      allowFractionalQty: json['allowFractionalQty'] == true,
      availableBaseQty: DecimalQty.parseOrZero(json['availableBaseQty']?.toString()),
      inStock: json['inStock'] == true,
      fromCache: false,
    );
  }

  final String code;
  final String codeType;
  final String productUnitId;
  final String productId;
  final String productName;
  final String? productSku;
  final String unitName;
  final String unitSymbol;
  final DecimalQty deductionQty;
  final int sellPrice;
  final int? originalPrice;
  final bool allowFractionalQty;
  final DecimalQty availableBaseQty;
  final bool inStock;
  final bool fromCache;
}

