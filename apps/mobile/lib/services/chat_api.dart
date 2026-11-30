import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

abstract interface class TokenStore {
  Future<String?> read();
  Future<void> write(String token);
  Future<void> clear();
}

abstract interface class RefreshTokenStore implements TokenStore {
  Future<String?> readRefresh();
  Future<void> writeRefresh(String token);
}

class SecureTokenStore implements RefreshTokenStore {
  SecureTokenStore({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();
  final FlutterSecureStorage _storage;
  static const _accessKey = 'chat.access_token';
  static const _refreshKey = 'chat.refresh_token';

  @override
  Future<String?> read() => _storage.read(key: _accessKey);
  @override
  Future<void> write(String token) => _storage.write(key: _accessKey, value: token);
  @override
  Future<String?> readRefresh() => _storage.read(key: _refreshKey);
  @override
  Future<void> writeRefresh(String token) => _storage.write(key: _refreshKey, value: token);
  @override
  Future<void> clear() async {
    await _storage.delete(key: _accessKey);
    await _storage.delete(key: _refreshKey);
  }
}

class ChatApiException implements Exception {
  const ChatApiException(this.message);
  final String message;
  @override
  String toString() => message;
}

class ChatApi {
  ChatApi({http.Client? client, TokenStore? tokenStore, String? baseUrl})
      : _client = client ?? http.Client(),
        tokenStore = tokenStore ?? SecureTokenStore(),
        baseUrl = (baseUrl ?? const String.fromEnvironment('API_BASE_URL',
          defaultValue: 'http://localhost:3000/api/v1')).replaceFirst(RegExp(r'/+$'), '');
  final http.Client _client;
  final TokenStore tokenStore;
  final String baseUrl;
  Future<bool>? _refreshFuture;

  Future<Map<String, dynamic>> register({required String username,
    required String displayName, String? email, required String password}) async {
    final body = <String, dynamic>{'username': username, 'displayName': displayName,
      'password': password, if (email != null && email.isNotEmpty) 'email': email};
    return _authenticate('/auth/register', body);
  }

  Future<Map<String, dynamic>> login({required String identifier,
    required String password}) => _authenticate('/auth/login',
      {'identifier': identifier, 'password': password});

  Future<Map<String, dynamic>> _authenticate(String path, Map<String, dynamic> body) async {
    final result = await _request('POST', path, body: body, authenticated: false,
      allowRefresh: false);
    final access = result['accessToken'] as String?;
    if (access == null || access.isEmpty) {
      throw const ChatApiException('The server did not return an access token.');
    }
    await tokenStore.write(access);
    final refresh = result['refreshToken'] as String?;
    if (refresh != null && tokenStore is RefreshTokenStore) {
      await (tokenStore as RefreshTokenStore).writeRefresh(refresh);
    }
    return result;
  }

  Future<Map<String, dynamic>> me() => _request('GET', '/auth/me');

  Future<List<Map<String, dynamic>>> conversations() async {
    final result = await _request('GET', '/conversations');
    final items = result['conversations'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<List<Map<String, dynamic>>> messages(String conversationId, {String? before}) async {
    final query = before == null ? '' : '?before=${Uri.encodeQueryComponent(before)}';
    final result = await _request('GET', '/conversations/$conversationId/messages$query');
    final items = result['messages'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<void> registerPushToken({required String deviceId, required String token, required String platform}) async {
    await _request('POST', '/devices/$deviceId/push-token',
      body: {'token': token, 'platform': platform});
  }

  Future<void> clearPushToken(String deviceId) async {
    await _request('DELETE', '/devices/$deviceId/push-token');
  }

  Future<void> recordReceipt({required String conversationId, required String messageId, required String status}) async {
    await _request('POST', '/conversations/$conversationId/messages/$messageId/receipt',
      body: {'status': status});
  }

  Future<void> createDirectConversation(String username) async {
    await _request('POST', '/conversations',
      body: {'type': 'DIRECT', 'participantUsernames': [username]});
  }

  Future<void> logout() async {
    final refresh = tokenStore is RefreshTokenStore
        ? await (tokenStore as RefreshTokenStore).readRefresh() : null;
    if (refresh != null) {
      try {
        await _send('POST', '/auth/logout', body: {'refreshToken': refresh},
          authenticated: false);
      } catch (_) {
        // Local sign-out must still complete if the network is unavailable.
      }
    }
    await tokenStore.clear();
  }

  Future<bool> _rotateRefreshToken() {
    if (_refreshFuture != null) return _refreshFuture!;
    final pending = _performRefresh();
    _refreshFuture = pending;
    return pending.whenComplete(() => _refreshFuture = null);
  }

  Future<bool> _performRefresh() async {
    if (tokenStore is! RefreshTokenStore) return false;
    try {
      final store = tokenStore as RefreshTokenStore;
      final refresh = await store.readRefresh();
      if (refresh == null || refresh.isEmpty) return false;
      final result = await _send('POST', '/auth/refresh',
        body: {'refreshToken': refresh}, authenticated: false);
      if (result.statusCode < 200 || result.statusCode >= 300) {
        await tokenStore.clear();
        return false;
      }
      final decoded = _decodeResponse(result);
      final access = decoded['accessToken'] as String?;
      final nextRefresh = decoded['refreshToken'] as String?;
      if (access == null || nextRefresh == null) {
        await tokenStore.clear();
        return false;
      }
      await store.write(access);
      await store.writeRefresh(nextRefresh);
      return true;
    } catch (_) {
      await tokenStore.clear();
      return false;
    }
  }

  Future<Map<String, dynamic>> _request(String method, String path,
      {Map<String, dynamic>? body, bool authenticated = true,
      bool allowRefresh = true}) async {
    final response = await _send(method, path, body: body, authenticated: authenticated);
    if (response.statusCode == 401 && authenticated && allowRefresh &&
        await _rotateRefreshToken()) {
      final retry = await _send(method, path, body: body, authenticated: true);
      if (retry.statusCode == 401) await tokenStore.clear();
      return _decodeResponse(retry);
    }
    if (response.statusCode == 401 && authenticated) await tokenStore.clear();
    return _decodeResponse(response);
  }

  Future<http.Response> _send(String method, String path,
      {Map<String, dynamic>? body, bool authenticated = true}) async {
    final token = authenticated ? await tokenStore.read() : null;
    final headers = <String, String>{'Accept': 'application/json',
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token'};
    final uri = Uri.parse('$baseUrl$path');
    try {
      if (method == 'POST') {
        return await _client.post(uri, headers: headers, body: jsonEncode(body))
          .timeout(const Duration(seconds: 20));
      }
      if (method == 'DELETE') {
        return await _client.delete(uri, headers: headers)
          .timeout(const Duration(seconds: 20));
      }
      return await _client.get(uri, headers: headers)
        .timeout(const Duration(seconds: 20));
    } catch (_) {
      throw const ChatApiException('Could not reach Chat. Check your connection and API address.');
    }
  }

  Map<String, dynamic> _decodeResponse(http.Response response) {
    dynamic decoded;
    try {
      decoded = response.body.isEmpty ? <String, dynamic>{} : jsonDecode(response.body);
    } catch (_) {
      throw const ChatApiException('The server returned an invalid response.');
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final message = decoded is Map<String, dynamic> ? decoded['message'] : null;
      final readable = message is List ? message.join(', ') :
        message is String ? message : 'Request failed (${response.statusCode}).';
      throw ChatApiException(readable);
    }
    if (decoded is! Map<String, dynamic>) {
      throw const ChatApiException('The server returned an unexpected response.');
    }
    return decoded;
  }

  void dispose() => _client.close();
}
