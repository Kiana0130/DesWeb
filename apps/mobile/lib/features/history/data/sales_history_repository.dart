import '../../../core/network/pos_api_client.dart';
import '../../receipt/domain/receipt_models.dart';

class PaginatedSalesResult {
  const PaginatedSalesResult({
    required this.items,
    required this.page,
    required this.totalItems,
    required this.totalPages,
  });

  final List<ReceiptSaleInfo> items;
  final int page;
  final int totalItems;
  final int totalPages;

  bool get hasMore => page < totalPages;
}

class SalesHistoryRepository {
  SalesHistoryRepository({required this._apiClient});

  final PosApiClient _apiClient;

  Future<PaginatedSalesResult> fetchSales({int page = 1, int limit = 20}) async {
    final res = await _apiClient.get(
      '/pos/sales',
      query: {'page': '$page', 'limit': '$limit'},
      includeAuth: true,
      includeDeviceId: true,
    );

    final rawList = (res.data as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(ReceiptSaleInfo.fromJson)
        .toList();

    final pag = res.pagination ?? const {};
    return PaginatedSalesResult(
      items: rawList,
      page: (pag['page'] as num?)?.toInt() ?? page,
      totalItems: (pag['totalItems'] as num?)?.toInt() ?? rawList.length,
      totalPages: (pag['totalPages'] as num?)?.toInt() ?? (rawList.isEmpty ? 0 : 1),
    );
  }
}
