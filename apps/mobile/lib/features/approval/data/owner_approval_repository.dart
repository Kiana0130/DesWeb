import '../../../core/network/pos_api_client.dart';

class OwnerApprovalTokenResult {
  const OwnerApprovalTokenResult({
    required this.approvalToken,
    required this.expiresInSeconds,
    required this.approvalMethod,
    required this.approverId,
    required this.approverFullName,
    required this.productUnitId,
    required this.finalUnitPrice,
  });

  factory OwnerApprovalTokenResult.fromJson(Map<String, dynamic> json) {
    final approvedBy = json['approvedBy'] as Map<String, dynamic>? ?? const {};
    return OwnerApprovalTokenResult(
      approvalToken: json['approvalToken']?.toString() ?? '',
      expiresInSeconds: (json['expiresInSeconds'] as num?)?.toInt() ?? 300,
      approvalMethod: json['approvalMethod']?.toString() ?? 'OWNER_PIN',
      approverId: approvedBy['id']?.toString() ?? '',
      approverFullName: approvedBy['fullName']?.toString() ?? 'Owner',
      productUnitId: json['productUnitId']?.toString() ?? '',
      finalUnitPrice: (json['finalUnitPrice'] as num?)?.toInt() ?? 0,
    );
  }

  final String approvalToken;
  final int expiresInSeconds;
  final String approvalMethod;
  final String approverId;
  final String approverFullName;
  final String productUnitId;
  final int finalUnitPrice;
}

/// Meminta token persetujuan sekali pakai melalui `POST /api/v1/auth/owner-approval`.
///
/// Keamanan (OPEN-02):
/// - PIN 6 digit dikirim langsung via HTTPS/API tanpa disimpan lokal atau dicatat log.
/// - Tidak membuat sesi login Owner atau menaikkan role kasir.
class OwnerApprovalRepository {
  OwnerApprovalRepository({required this._apiClient});

  final PosApiClient _apiClient;

  Future<OwnerApprovalTokenResult> requestOverrideApproval({
    required String ownerPin,
    required String productUnitId,
    required int finalUnitPrice,
    String? reason,
  }) async {
    final res = await _apiClient.post(
      '/auth/owner-approval',
      body: {
        'ownerPin': ownerPin,
        'productUnitId': productUnitId,
        'finalUnitPrice': finalUnitPrice,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
      includeAuth: true,
      includeDeviceId: true,
    );
    return OwnerApprovalTokenResult.fromJson(res.data as Map<String, dynamic>);
  }
}
