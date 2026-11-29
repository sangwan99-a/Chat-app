import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

abstract interface class TokenStore {
  Future<String?> read();
  Future<void> write(String token);
  Future<void> clear();
}

class SecureTokenStore implements TokenStore {
  SecureTokenStore({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();
  final FlutterSecureStorage _storage;
  static const _key = 'chat.access_token';
  @override
  Future<String?> read() => _storage.read(key: _key);
  @override
  Future<void> write(String token) => _storage.write(key: _key, value: token);
  @override
  Future<void> clear() => _storage.delete(key: _key);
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
    final result = await _request('POST', path, body: body);
    final token = result['accessToken'] as String?;
    if (token == null || token.isEmpty) {
      throw const ChatApiException('The server did not return an access token.');
    }
    await tokenStore.write(token);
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

  Future<void> createDirectConversation(String username) async {
    await _request('POST', '/conversations',
      body: {'type': 'DIRECT', 'participantUsernames': [username]});
  }

  Future<void> logout() => tokenStore.clear();

  Future<Map<String, dynamic>> _request(String method, String path,
      {Map<String, dynamic>? body}) async {
    final token = await tokenStore.read();
    final headers = <String, String>{'Accept': 'application/json',
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token'};
    final uri = Uri.parse('$baseUrl$path');
    late http.Response response;
    try {
      if (method == 'POST') {
        response = await _client.post(uri, headers: headers, body: jsonEncode(body))
          .timeout(const Duration(seconds: 20));
      } else {
        response = await _client.get(uri, headers: headers)
          .timeout(const Duration(seconds: 20));
      }
    } catch (_) {
      throw const ChatApiException('Could not reach Chat. Check your connection and API address.');
    }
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
      if (response.statusCode == 401) await tokenStore.clear();
      throw ChatApiException(readable);
    }
    if (decoded is! Map<String, dynamic>) {
      throw const ChatApiException('The server returned an unexpected response.');
    }
    return decoded;
  }

  void dispose() => _client.close();
}
