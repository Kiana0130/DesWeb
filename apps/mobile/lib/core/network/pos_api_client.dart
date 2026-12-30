import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../errors/api_exception.dart';
import '../storage/secure_storage_service.dart';
import '../utils/idempotency.dart';

class ApiResponse {
  const ApiResponse({
    required this.statusCode,
    required this.data,
    this.meta,
    this.requestId,
    this.idempotentReplayed = false,
  });

  final int statusCode;
  final dynamic data;
  final Map<String, dynamic>? meta;
  final String? requestId;
  final bool idempotentReplayed;

  Map<String, dynamic>? get pagination {
    final raw = meta?['pagination'];
    return raw is Map<String, dynamic> ? raw : null;
  }
}

/// HTTP client terpusat untuk POS Android Cahaya Maspul.
///
/// Fitur utama:
/// - Base URL dinamis sesuai `AppConfig`
/// - Timeout otomatis & pemetaan `ApiException` standar
/// - Header `Authorization: Bearer`, `X-Device-Id`, `X-Request-Id`, `Idempotency-Key`
/// - Rotasi refresh token otomatis dengan single-flight lock saat 401 (anti refresh storm)
/// - Deteksi langsung `403 DEVICE_REVOKED`
class PosApiClient {
  PosApiClient({
    required String baseUrl,
    required this._secureStorage,
    http.Client? httpClient,
    this._timeout = const Duration(seconds: 20),
  }) : _baseUrl = baseUrl.replaceAll(RegExp(r'/+$'), ''),
       _httpClient = httpClient ?? http.Client();

  static const Set<String> _noRefreshPaths = {
    '/auth/login',
    '/auth/refresh',
    '/auth/logout',
  };

  String _baseUrl;
  final SecureStoragePort _secureStorage;
  final http.Client _httpClient;
  final Duration _timeout;

  Future<void>? _refreshInFlight;
  void Function()? onSessionExpired;
  void Function(String message)? onDeviceRevoked;

  String get baseUrl => _baseUrl;

  void updateBaseUrl(String newBaseUrl) {
    _baseUrl = newBaseUrl.trim().replaceAll(RegExp(r'/+$'), '');
  }

  Future<ApiResponse> get(
    String path, {
    Map<String, String?>? query,
    bool includeAuth = true,
    bool includeDeviceId = true,
    bool allowRefresh = true,
  }) {
    return _request(
      method: 'GET',
      path: path,
      query: query,
      includeAuth: includeAuth,
      includeDeviceId: includeDeviceId,
      allowRefresh: allowRefresh,
    );
  }

  Future<ApiResponse> post(
    String path, {
    Object? body,
    String? idempotencyKey,
    bool includeAuth = true,
    bool includeDeviceId = true,
    bool allowRefresh = true,
  }) {
    return _request(
      method: 'POST',
      path: path,
      body: body,
      idempotencyKey: idempotencyKey,
      includeAuth: includeAuth,
      includeDeviceId: includeDeviceId,
      allowRefresh: allowRefresh,
    );
  }

  Future<ApiResponse> patch(
    String path, {
    Object? body,
    String? idempotencyKey,
    bool includeAuth = true,
    bool includeDeviceId = true,
    bool allowRefresh = true,
  }) {
    return _request(
      method: 'PATCH',
      path: path,
      body: body,
      idempotencyKey: idempotencyKey,
      includeAuth: includeAuth,
      includeDeviceId: includeDeviceId,
      allowRefresh: allowRefresh,
    );
  }

  Future<ApiResponse> delete(
    String path, {
    bool includeAuth = true,
    bool includeDeviceId = true,
    bool allowRefresh = true,
  }) {
    return _request(
      method: 'DELETE',
      path: path,
      includeAuth: includeAuth,
      includeDeviceId: includeDeviceId,
      allowRefresh: allowRefresh,
    );
  }

  Future<ApiResponse> postMultipartFile(
    String path, {
    required String fieldName,
    required String filePath,
    bool includeAuth = true,
    bool includeDeviceId = true,
    bool allowRefresh = true,
    bool retried = false,
  }) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final uri = _buildUri(normalizedPath, null);
    final requestId = IdempotencyHelper.generateUuidV4();

    final req = http.MultipartRequest('POST', uri);
    req.headers['Accept'] = 'application/json';
    req.headers['X-Request-Id'] = requestId;

    if (includeAuth) {
      final token = await _secureStorage.read(SecureStorageKeys.accessToken);
      if (token != null && token.isNotEmpty) {
        req.headers['Authorization'] = 'Bearer $token';
      }
    }
    if (includeDeviceId) {
      final deviceUuid = await _secureStorage.read(SecureStorageKeys.deviceIdentifier);
      if (deviceUuid != null && deviceUuid.isNotEmpty) {
        req.headers['X-Device-Id'] = deviceUuid;
      }
    }

    req.files.add(await http.MultipartFile.fromPath(fieldName, filePath));

    final http.Response response;
    try {
      final streamed = await _httpClient.send(req).timeout(const Duration(seconds: 40));
      response = await http.Response.fromStream(streamed).timeout(const Duration(seconds: 40));
    } on TimeoutException {
      throw const ApiException(
        statusCode: 0,
        code: 'TIMEOUT',
        message: 'Unggah foto melebihi batas waktu.',
        isTimeout: true,
      );
    } on SocketException {
      throw const ApiException(
        statusCode: 0,
        code: 'NETWORK_ERROR',
        message: 'Tidak dapat terhubung ke server.',
        isNetworkError: true,
      );
    } on http.ClientException {
      throw const ApiException(
        statusCode: 0,
        code: 'NETWORK_ERROR',
        message: 'Koneksi ke server terputus saat unggah foto.',
        isNetworkError: true,
      );
    }

    final parsed = _tryDecodeJson(response.body);
    if (response.statusCode == 401 && includeAuth && allowRefresh && !retried) {
      await refreshTokensSingleFlight();
      return postMultipartFile(
        path,
        fieldName: fieldName,
        filePath: filePath,
        includeAuth: includeAuth,
        includeDeviceId: includeDeviceId,
        allowRefresh: allowRefresh,
        retried: true,
      );
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      final err = _buildApiException(response, parsed);
      if (err.isDeviceRevoked) {
        await clearSessionTokensOnly();
        onDeviceRevoked?.call(err.userMessage);
      }
      throw err;
    }

    final data = parsed is Map<String, dynamic> && parsed.containsKey('data')
        ? parsed['data']
        : parsed;
    final meta = parsed is Map<String, dynamic> && parsed['meta'] is Map<String, dynamic>
        ? parsed['meta'] as Map<String, dynamic>
        : null;

    return ApiResponse(
      statusCode: response.statusCode,
      data: data,
      meta: meta,
      requestId: response.headers['x-request-id'] ?? meta?['requestId']?.toString(),
    );
  }

  Future<ApiResponse> _request({
    required String method,
    required String path,
    Map<String, String?>? query,
    Object? body,
    String? idempotencyKey,
    bool includeAuth = true,
    bool includeDeviceId = true,
    bool allowRefresh = true,
    bool retried = false,
  }) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final uri = _buildUri(normalizedPath, query);
    final requestId = IdempotencyHelper.generateUuidV4();

    final headers = <String, String>{
      'Accept': 'application/json',
      'X-Request-Id': requestId,
    };

    if (body != null) {
      headers['Content-Type'] = 'application/json';
    }

    if (idempotencyKey != null && idempotencyKey.trim().isNotEmpty) {
      headers['Idempotency-Key'] = idempotencyKey.trim();
    }

    if (includeAuth) {
      final token = await _secureStorage.read(SecureStorageKeys.accessToken);
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }
    }

    if (includeDeviceId) {
      final deviceUuid = await _secureStorage.read(SecureStorageKeys.deviceIdentifier);
      if (deviceUuid != null && deviceUuid.isNotEmpty) {
        headers['X-Device-Id'] = deviceUuid;
      }
    }

    final http.Response response;
    try {
      final req = http.Request(method, uri);
      req.headers.addAll(headers);
      if (body != null) {
        req.body = body is String ? body : jsonEncode(body);
      }
      final streamed = await _httpClient.send(req).timeout(_timeout);
      response = await http.Response.fromStream(streamed).timeout(_timeout);
    } on TimeoutException {
      throw const ApiException(
        statusCode: 0,
        code: 'TIMEOUT',
        message: 'Permintaan melebihi batas waktu.',
        isTimeout: true,
      );
    } on SocketException {
      throw const ApiException(
        statusCode: 0,
        code: 'NETWORK_ERROR',
        message: 'Tidak dapat terhubung ke server.',
        isNetworkError: true,
      );
    } on http.ClientException {
      throw const ApiException(
        statusCode: 0,
        code: 'NETWORK_ERROR',
        message: 'Koneksi ke server terputus.',
        isNetworkError: true,
      );
    }

    final parsed = _tryDecodeJson(response.body);

    if (response.statusCode == 401 &&
        includeAuth &&
        allowRefresh &&
        !retried &&
        !_noRefreshPaths.contains(normalizedPath)) {
      await refreshTokensSingleFlight();
      return _request(
        method: method,
        path: normalizedPath,
        query: query,
        body: body,
        idempotencyKey: idempotencyKey,
        includeAuth: includeAuth,
        includeDeviceId: includeDeviceId,
        allowRefresh: allowRefresh,
        retried: true,
      );
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      final err = _buildApiException(response, parsed);
      if (err.isDeviceRevoked) {
        await clearSessionTokensOnly();
        onDeviceRevoked?.call(err.userMessage);
      }
      throw err;
    }

    final data = parsed is Map<String, dynamic> && parsed.containsKey('data')
        ? parsed['data']
        : parsed;
    final meta = parsed is Map<String, dynamic> && parsed['meta'] is Map<String, dynamic>
        ? parsed['meta'] as Map<String, dynamic>
        : null;
    final replayedHeader = response.headers['x-idempotent-replayed']?.toLowerCase() == 'true';

    return ApiResponse(
      statusCode: response.statusCode,
      data: data,
      meta: meta,
      requestId: response.headers['x-request-id'] ?? meta?['requestId']?.toString(),
      idempotentReplayed: replayedHeader,
    );
  }

  /// Rotasi refresh token POS dengan single-flight lock agar 401 paralel tidak
  /// memicu double-refresh (reuse detection).
  Future<void> refreshTokensSingleFlight() {
    if (_refreshInFlight != null) return _refreshInFlight!;

    final future = _executeRefresh();
    _refreshInFlight = future;
    future.then<void>((_) {}, onError: (_) {}).whenComplete(() {
      _refreshInFlight = null;
    });
    return future;
  }

  Future<void> _executeRefresh() async {
    final refreshToken = await _secureStorage.read(SecureStorageKeys.refreshToken);
    final deviceUuid = await _secureStorage.read(SecureStorageKeys.deviceIdentifier);

    if (refreshToken == null || refreshToken.isEmpty || deviceUuid == null || deviceUuid.isEmpty) {
      await clearSessionTokensOnly();
      onSessionExpired?.call();
      throw const ApiException(
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: 'Refresh token tidak tersedia.',
      );
    }

    try {
      final res = await _request(
        method: 'POST',
        path: '/auth/refresh',
        body: {'refreshToken': refreshToken},
        includeAuth: false,
        includeDeviceId: true,
        allowRefresh: false,
      );

      final map = res.data as Map<String, dynamic>?;
      final newAccess = map?['accessToken']?.toString();
      final newRefresh = map?['refreshToken']?.toString();
      if (newAccess == null || newAccess.isEmpty || newRefresh == null || newRefresh.isEmpty) {
        throw const ApiException(
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Respons refresh token tidak lengkap.',
        );
      }

      await _secureStorage.write(SecureStorageKeys.accessToken, newAccess);
      await _secureStorage.write(SecureStorageKeys.refreshToken, newRefresh);
    } on ApiException catch (e) {
      if (e.isDeviceRevoked) {
        rethrow;
      }
      if (!e.isNetworkError && !e.isTimeout) {
        await clearSessionTokensOnly();
        onSessionExpired?.call();
      }
      rethrow;
    }
  }

  /// Menghapus HANYA access & refresh token (TIDAK PERNAH menghapus device UUID!).
  Future<void> clearSessionTokensOnly() async {
    await _secureStorage.delete(SecureStorageKeys.accessToken);
    await _secureStorage.delete(SecureStorageKeys.refreshToken);
  }

  Uri _buildUri(String normalizedPath, Map<String, String?>? query) {
    final raw = '$_baseUrl$normalizedPath';
    final baseUri = Uri.parse(raw);
    if (query == null || query.isEmpty) return baseUri;
    final filtered = <String, String>{};
    query.forEach((k, v) {
      if (v != null && v.trim().isNotEmpty) {
        filtered[k] = v.trim();
      }
    });
    if (filtered.isEmpty) return baseUri;
    return baseUri.replace(queryParameters: {...baseUri.queryParameters, ...filtered});
  }

  dynamic _tryDecodeJson(String body) {
    if (body.trim().isEmpty) return null;
    try {
      return jsonDecode(body);
    } catch (_) {
      return null;
    }
  }

  ApiException _buildApiException(http.Response response, dynamic parsed) {
    final errMap = parsed is Map<String, dynamic> && parsed['error'] is Map<String, dynamic>
        ? parsed['error'] as Map<String, dynamic>
        : <String, dynamic>{};

    final code = errMap['code']?.toString() ??
        (response.statusCode == 401
            ? 'UNAUTHORIZED'
            : response.statusCode == 403
                ? 'FORBIDDEN_ROLE'
                : 'HTTP_ERROR');

    return ApiException(
      statusCode: response.statusCode,
      code: code,
      message: errMap['message']?.toString() ?? 'Permintaan gagal (HTTP ${response.statusCode}).',
      details: errMap['details'] is List ? errMap['details'] as List<dynamic> : null,
      requestId: errMap['requestId']?.toString() ?? response.headers['x-request-id'],
    );
  }

  void dispose() {
    _httpClient.close();
  }
}
