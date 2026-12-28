import '../../../core/network/pos_api_client.dart';
import '../domain/receipt_models.dart';

class ReceiptRepository {
  ReceiptRepository({required this._apiClient});

  final PosApiClient _apiClient;

  Future<DigitalReceipt> fetchReceipt(String saleId) async {
    final res = await _apiClient.get(
      '/pos/sales/${Uri.encodeComponent(saleId)}/receipt',
      includeAuth: true,
      includeDeviceId: true,
    );
    return DigitalReceipt.fromJson(res.data as Map<String, dynamic>);
  }
}
