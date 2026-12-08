import 'dart:convert';
import 'dart:math';
import 'package:crypto/crypto.dart';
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
  static const _installationKey = 'chat.installation_id';

  @override
  Future<String?> read() => _storage.read(key: _accessKey);
  @override
  Future<void> write(String token) => _storage.write(key: _accessKey, value: token);
  @override
  Future<String?> readRefresh() => _storage.read(key: _refreshKey);
  @override
  Future<void> writeRefresh(String token) => _storage.write(key: _refreshKey, value: token);
  Future<String?> readInstallationId() => _storage.read(key: _installationKey);
  Future<void> writeInstallationId(String id) => _storage.write(key: _installationKey, value: id);
  @override
  Future<void> clear() async {
    await _storage.delete(key: _accessKey);
    await _storage.delete(key: _refreshKey);
  }
}

class ChatApiException implements Exception {
  const ChatApiException(this.message, {this.retryable = false});
  final String message;
  final bool retryable;
  @override
  String toString() => message;
}

class MessagePage {
  const MessagePage({required this.messages, required this.nextCursor});
  final List<Map<String, dynamic>> messages;
  final String? nextCursor;
  bool get hasMore => nextCursor != null;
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
    final installationId = await _installationId();
    final result = await _request('POST', path, body: {...body,
      'installationId': installationId, 'installationLabel': 'Chat app'}, authenticated: false,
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

  Future<String> _installationId() async {
    final storage = tokenStore;
    if (storage is SecureTokenStore) {
      final existing = await storage.readInstallationId();
      if (existing != null && existing.isNotEmpty) return existing;
      final id = _newUuidV4();
      await storage.writeInstallationId(id);
      return id;
    }
    return _fallbackInstallationId ??= _newUuidV4();
  }

  String? _fallbackInstallationId;

  String _newUuidV4() {
    final random = Random.secure();
    final bytes = List<int>.generate(16, (_) => random.nextInt(256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    final hex = bytes.map((value) => value.toRadixString(16).padLeft(2, '0')).join();
    return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
  }

  Future<String> currentInstallationId() => _installationId();

  Future<List<Map<String, dynamic>>> installations() async {
    final result = await _request('GET', '/installations/me');
    final items = result['installations'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<void> revokeInstallation(String installationId) async {
    await _request('DELETE', '/installations/${Uri.encodeComponent(installationId)}');
  }

  Future<void> changePassword({required String currentPassword, required String newPassword}) async {
    await _request('POST', '/auth/change-password', body: {
      'currentPassword': currentPassword,
      'newPassword': newPassword,
    });
    // The server revokes every refresh-session family after a password change.
    await tokenStore.clear();
  }

  Future<Map<String, dynamic>> me() => _request('GET', '/auth/me');

  /// Exports server-held account data; ciphertext stays opaque and private E2EE keys never reach the API.
  Future<Map<String, dynamic>> exportMyData() => _request('GET', '/users/me/export');

  Future<Map<String, dynamic>> updateProfile({required String displayName}) async {
    final result = await _request('PATCH', '/users/me', body: {'displayName': displayName});
    final user = result['user'];
    if (user is! Map<String, dynamic>) throw const ChatApiException('The server returned an invalid profile.');
    return user;
  }

  Future<Map<String, dynamic>> updatePrivacySettings({
    required bool readReceiptsEnabled,
    bool? showOnlineStatus,
  }) async {
    final result = await _request('PATCH', '/users/me/privacy',
      body: {'readReceiptsEnabled': readReceiptsEnabled,
        if (showOnlineStatus != null) 'showOnlineStatus': showOnlineStatus});
    final settings = result['settings'];
    if (settings is! Map<String, dynamic>) {
      throw const ChatApiException('The server returned invalid privacy settings.');
    }
    return settings;
  }

  Future<List<Map<String, dynamic>>> blockedUsers() async {
    final result = await _request('GET', '/users/blocks');
    final items = result['users'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<void> blockUser(String username) async {
    await _request('POST', '/users/blocks/${Uri.encodeComponent(username)}');
  }

  Future<void> unblockUser(String username) async {
    await _request('DELETE', '/users/blocks/${Uri.encodeComponent(username)}');
  }

  Future<List<Map<String, dynamic>>> searchUsers(String query) async {
    final normalized = query.trim();
    if (normalized.length < 3) return const [];
    final result = await _request('GET',
      '/users/search?query=${Uri.encodeQueryComponent(normalized)}');
    final items = result['users'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<List<Map<String, dynamic>>> conversations() async {
    final result = await _request('GET', '/conversations');
    final items = result['conversations'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<MessagePage> messagesPage(String conversationId, {String? before}) async {
    final query = before == null ? '' : '?before=${Uri.encodeQueryComponent(before)}';
    final result = await _request('GET', '/conversations/$conversationId/messages$query');
    final items = result['messages'];
    final messages = items is List
        ? items.whereType<Map<String, dynamic>>().toList()
        : <Map<String, dynamic>>[];
    final cursor = result['nextCursor'];
    return MessagePage(
      messages: messages,
      nextCursor: cursor is String && cursor.isNotEmpty ? cursor : null,
    );
  }

  Future<List<Map<String, dynamic>>> messages(String conversationId, {String? before}) async =>
      (await messagesPage(conversationId, before: before)).messages;

  Future<List<Map<String, dynamic>>> pinnedMessages(String conversationId) async {
    final result = await _request('GET', '/conversations/$conversationId/messages/pinned');
    final items = result['messages'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  /// Registers public key material generated by the approved client crypto layer.
  /// Never pass private keys, seeds, session state, or plaintext to this method.
  Future<Map<String, dynamic>> registerDevice({
    String? deviceLabel,
    required String identityKey,
    required String signedPreKey,
    required int signedPreKeyId,
    required String signedPreKeySignature,
    required List<Map<String, dynamic>> oneTimePreKeys,
  }) async {
    final result = await _request('POST', '/devices', body: {
      if (deviceLabel != null && deviceLabel.isNotEmpty) 'deviceLabel': deviceLabel,
      'identityKey': identityKey,
      'signedPreKey': signedPreKey,
      'signedPreKeyId': signedPreKeyId,
      'signedPreKeySignature': signedPreKeySignature,
      'oneTimePreKeys': oneTimePreKeys,
    });
    final device = result['device'];
    if (device is! Map<String, dynamic>) {
      throw const ChatApiException('The server returned an invalid device registration.');
    }
    return device;
  }

  Future<List<Map<String, dynamic>>> devices() async {
    final result = await _request('GET', '/devices/me');
    final items = result['devices'];
    if (items is! List) {
      throw const ChatApiException('The server returned an invalid device inventory.');
    }
    final ids = <String>{};
    final devices = <Map<String, dynamic>>[];
    for (final item in items) {
      if (item is! Map<String, dynamic>) {
        throw const ChatApiException('The server returned an invalid device entry.');
      }
      final id = item['id'];
      final label = item['deviceLabel'];
      final identityKey = item['identityKey'];
      final signedPreKey = item['signedPreKey'];
      final signedPreKeyId = item['signedPreKeyId'];
      final signature = item['signedPreKeySignature'];
      final fingerprint = item['identityKeyFingerprint'];
      final createdAt = item['createdAt'];
      final lastSeenAt = item['lastSeenAt'];
      final count = item['_count'];
      if (id is! String || id.isEmpty || !ids.add(id) ||
          (label != null && label is! String) ||
          (label is String && label.isEmpty) ||
          identityKey is! String || signedPreKey is! String ||
          signedPreKeyId is! int || signedPreKeyId < 1 ||
          signature is! String || signature.isEmpty ||
          fingerprint is! String ||
          createdAt is! String || DateTime.tryParse(createdAt) == null ||
          (lastSeenAt != null &&
              (lastSeenAt is! String || DateTime.tryParse(lastSeenAt) == null)) ||
          count is! Map || count['oneTimePreKeys'] is! int ||
          (count['oneTimePreKeys'] as int) < 0) {
        throw const ChatApiException('The server returned an incomplete or malformed device entry.');
      }
      _requireCanonicalBase64(identityKey, 'device identity key');
      _requireCanonicalBase64(signedPreKey, 'device signed prekey');
      _requireCanonicalBase64(signature, 'device signed prekey signature');
      final expectedFingerprint =
          'sha256:${sha256.convert(utf8.encode(identityKey))}';
      if (fingerprint != expectedFingerprint) {
        throw const ChatApiException('The server returned a mismatched device identity fingerprint.');
      }
      devices.add(item);
    }
    return devices;
  }

  Future<Map<String, dynamic>> uploadOneTimePreKeys({
    required String deviceId,
    required List<Map<String, dynamic>> oneTimePreKeys,
  }) async => _request('POST',
      '/devices/${Uri.encodeComponent(deviceId)}/one-time-prekeys',
      body: {'oneTimePreKeys': oneTimePreKeys});

  Future<void> revokeDevice(String deviceId) async {
    await _request('DELETE', '/devices/${Uri.encodeComponent(deviceId)}');
  }

  /// Fetches another user's public prekey bundles. The crypto layer must
  /// verify signedPreKeySignature and authenticate the identity key.
  void _requireCanonicalBase64(String value, String field) {
    try {
      final decoded = base64Decode(value);
      if (decoded.isEmpty || base64Encode(decoded) != value) {
        throw const FormatException();
      }
    } on FormatException {
      throw ChatApiException('The server returned an invalid $field.');
    }
  }

  Future<Map<String, dynamic>> keyBundleRoster(String username) async {
    final result = await _request('GET', '/keys/${Uri.encodeComponent(username)}');
    final revision = result['deviceRosterVersion'];
    final active = result['devices'];
    final revoked = result['revokedDevices'];
    if (result['username'] != username.toLowerCase() ||
        revision is! int || revision < 0 ||
        active is! List || revoked is! List) {
      throw const ChatApiException('The server returned an incomplete peer device roster.');
    }

    final activeIds = <String>{};
    for (final item in active) {
      if (item is! Map<String, dynamic> ||
          item['id'] is! String || (item['id'] as String).isEmpty ||
          item['identityKey'] is! String || (item['identityKey'] as String).isEmpty ||
          item['signedPreKey'] is! String || (item['signedPreKey'] as String).isEmpty ||
          item['signedPreKeyId'] is! int || (item['signedPreKeyId'] as int) < 1 ||
          item['signedPreKeySignature'] is! String ||
          (item['signedPreKeySignature'] as String).isEmpty ||
          (item['deviceLabel'] != null && item['deviceLabel'] is! String) ||
          (item['oneTimePreKey'] != null &&
              (item['oneTimePreKey'] is! Map<String, dynamic> ||
                  (item['oneTimePreKey'] as Map<String, dynamic>)['keyId'] is! int ||
                  ((item['oneTimePreKey'] as Map<String, dynamic>)['keyId'] as int) < 1 ||
                  (item['oneTimePreKey'] as Map<String, dynamic>)['publicKey'] is! String ||
                  ((item['oneTimePreKey'] as Map<String, dynamic>)['publicKey'] as String).isEmpty)) ||
          !activeIds.add(item['id'] as String)) {
        throw const ChatApiException('The server returned an invalid active peer device entry.');
      }
      _requireCanonicalBase64(item['identityKey'] as String, 'peer identity key');
      _requireCanonicalBase64(item['signedPreKey'] as String, 'peer signed prekey');
      _requireCanonicalBase64(item['signedPreKeySignature'] as String, 'peer signed prekey signature');
      final oneTimePreKey = item['oneTimePreKey'];
      if (oneTimePreKey != null) {
        _requireCanonicalBase64(
          (oneTimePreKey as Map<String, dynamic>)['publicKey'] as String,
          'peer one-time prekey',
        );
      }
    }

    final revokedIds = <String>{};
    for (final item in revoked) {
      if (item is! Map<String, dynamic> ||
          item['id'] is! String || (item['id'] as String).isEmpty ||
          item['identityKeyFingerprint'] is! String ||
          !RegExp(r'^sha256:[a-f0-9]{64}

  Future<List<Map<String, dynamic>>> keyBundles(String username) async {
    final result = await keyBundleRoster(username);
    final items = result['devices'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<void> deleteMessage({required String conversationId, required String messageId}) async {
    await _request('DELETE', '/conversations/$conversationId/messages/$messageId');
  }

  Future<void> setReaction({required String conversationId, required String messageId, required String emoji}) async {
    await _request('PUT', '/conversations/$conversationId/messages/$messageId/reaction', body: {'emoji': emoji});
  }
  Future<void> removeReaction({required String conversationId, required String messageId}) async {
    await _request('DELETE', '/conversations/$conversationId/messages/$messageId/reaction');
  }
  Future<void> pinMessage({required String conversationId, required String messageId}) async {
    await _request('PUT', '/conversations/$conversationId/messages/$messageId/pin');
  }
  Future<void> unpinMessage({required String conversationId, required String messageId}) async {
    await _request('DELETE', '/conversations/$conversationId/messages/$messageId/pin');
  }

  Future<void> recordReceipt({required String conversationId, required String messageId, required String status}) async {
    await _request('POST', '/conversations/$conversationId/messages/$messageId/receipt',
      body: {'status': status});
  }

  Future<void> createDirectConversation(String username) async {
    await _request('POST', '/conversations',
      body: {'type': 'DIRECT', 'participantUsernames': [username]});
  }

  Future<String> createGroupConversation({
    required String title,
    required List<String> participantUsernames,
  }) async {
    final result = await _request('POST', '/conversations', body: {
      'type': 'GROUP',
      'title': title.trim(),
      'participantUsernames': participantUsernames,
    });
    final conversation = result['conversation'];
    if (conversation is! Map<String, dynamic> || conversation['id'] is! String) {
      throw const ChatApiException('The server returned an invalid group conversation.');
    }
    return conversation['id'] as String;
  }

  Future<Map<String, dynamic>> updateConversationPreferences(String conversationId, {bool? archived, String? mutedUntil, bool? pinned, bool clearMute = false}) async {
    final result = await _request('PATCH', '/conversations/${Uri.encodeComponent(conversationId)}/preferences', body: {
      if (archived != null) 'archived': archived,
      if (pinned != null) 'pinned': pinned,
      if (mutedUntil != null || clearMute) 'mutedUntil': mutedUntil,
    });
    final preferences = result['preferences'];
    if (preferences is! Map<String, dynamic>) throw const ChatApiException('The server returned invalid conversation preferences.');
    return preferences;
  }

  Future<void> updateGroupTitle(String conversationId, String title) async {
    await _request('PATCH', '/conversations/${Uri.encodeComponent(conversationId)}/group',
      body: {'title': title.trim()});
  }

  Future<void> addGroupMembers(String conversationId, List<String> usernames) async {
    await _request('POST', '/conversations/${Uri.encodeComponent(conversationId)}/members',
      body: {'usernames': usernames});
  }

  Future<void> updateGroupMemberRole(String conversationId, String username, String role) async {
    if (role != 'ADMIN' && role != 'MEMBER') {
      throw const ChatApiException('Unsupported group member role.');
    }
    await _request('PATCH',
      '/conversations/${Uri.encodeComponent(conversationId)}/members/${Uri.encodeComponent(username)}/role',
      body: {'role': role});
  }

  Future<void> removeGroupMember(String conversationId, String username) async {
    await _request('DELETE',
      '/conversations/${Uri.encodeComponent(conversationId)}/members/${Uri.encodeComponent(username)}');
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

  /// Returns a usable access token for a new realtime handshake.
  /// Refreshes shortly before expiry so reconnects never reuse a stale JWT.
  Future<String?> realtimeAccessToken({Duration refreshSkew = const Duration(seconds: 60)}) async {
    var token = await tokenStore.read();
    if (token == null || token.isEmpty) return null;
    var expiry = _jwtExpiry(token);
    if (expiry == null) return null;
    if (expiry.isAfter(DateTime.now().toUtc().add(refreshSkew))) return token;
    try {
      await _rotateRefreshToken();
    } on ChatApiException catch (error) {
      if (!error.retryable) return null;
    }
    token = await tokenStore.read();
    if (token == null || token.isEmpty) return null;
    expiry = _jwtExpiry(token);
    if (expiry == null || !expiry.isAfter(DateTime.now().toUtc().add(const Duration(seconds: 5)))) return null;
    return token;
  }

  DateTime? _jwtExpiry(String token) {
    try {
      final parts = token.split('.');
      if (parts.length != 3) return null;
      final payload = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))));
      if (payload is! Map<String, dynamic> || payload['exp'] is! num) return null;
      return DateTime.fromMillisecondsSinceEpoch(((payload['exp'] as num) * 1000).round(), isUtc: true);
    } catch (_) {
      return null;
    }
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
      if (result.statusCode == 401 || result.statusCode == 403) {
        await tokenStore.clear();
        return false;
      }
      if (result.statusCode < 200 || result.statusCode >= 300) {
        _decodeResponse(result);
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
    } on ChatApiException catch (error) {
      if (error.retryable) rethrow;
      await tokenStore.clear();
      return false;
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
      if (method == 'PATCH') {
        return await _client.patch(uri, headers: headers, body: jsonEncode(body))
          .timeout(const Duration(seconds: 20));
      }
      if (method == 'PUT') {
        return await _client.put(uri, headers: headers, body: jsonEncode(body))
          .timeout(const Duration(seconds: 20));
      }
      if (method == 'DELETE') {
        return await _client.delete(uri, headers: headers)
          .timeout(const Duration(seconds: 20));
      }
      return await _client.get(uri, headers: headers)
        .timeout(const Duration(seconds: 20));
    } on ChatApiException {
      rethrow;
    } catch (_) {
      throw const ChatApiException(
        'Could not reach Chat. Check your connection and API address.',
        retryable: true,
      );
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
      throw ChatApiException(readable,
        retryable: response.statusCode == 429 || response.statusCode >= 500);
    }
    if (decoded is! Map<String, dynamic>) {
      throw const ChatApiException('The server returned an unexpected response.');
    }
    return decoded;
  }

  void dispose() => _client.close();
}
)
              .hasMatch(item['identityKeyFingerprint'] as String) ||
          item['revokedAt'] is! String ||
          DateTime.tryParse(item['revokedAt'] as String) == null ||
          item.containsKey('identityKey') ||
          item.containsKey('signedPreKey') ||
          item.containsKey('signedPreKeyId') ||
          item.containsKey('signedPreKeySignature') ||
          item.containsKey('oneTimePreKey') ||
          (item['deviceLabel'] != null && item['deviceLabel'] is! String) ||
          !revokedIds.add(item['id'] as String) ||
          activeIds.contains(item['id'])) {
        throw const ChatApiException('The server returned an invalid revoked peer device entry.');
      }
    }
    return result;
  }

  Future<List<Map<String, dynamic>>> keyBundles(String username) async {
    final result = await keyBundleRoster(username);
    final items = result['devices'];
    return items is List ? items.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<void> deleteMessage({required String conversationId, required String messageId}) async {
    await _request('DELETE', '/conversations/$conversationId/messages/$messageId');
  }

  Future<void> setReaction({required String conversationId, required String messageId, required String emoji}) async {
    await _request('PUT', '/conversations/$conversationId/messages/$messageId/reaction', body: {'emoji': emoji});
  }
  Future<void> removeReaction({required String conversationId, required String messageId}) async {
    await _request('DELETE', '/conversations/$conversationId/messages/$messageId/reaction');
  }
  Future<void> pinMessage({required String conversationId, required String messageId}) async {
    await _request('PUT', '/conversations/$conversationId/messages/$messageId/pin');
  }
  Future<void> unpinMessage({required String conversationId, required String messageId}) async {
    await _request('DELETE', '/conversations/$conversationId/messages/$messageId/pin');
  }

  Future<void> recordReceipt({required String conversationId, required String messageId, required String status}) async {
    await _request('POST', '/conversations/$conversationId/messages/$messageId/receipt',
      body: {'status': status});
  }

  Future<void> createDirectConversation(String username) async {
    await _request('POST', '/conversations',
      body: {'type': 'DIRECT', 'participantUsernames': [username]});
  }

  Future<String> createGroupConversation({
    required String title,
    required List<String> participantUsernames,
  }) async {
    final result = await _request('POST', '/conversations', body: {
      'type': 'GROUP',
      'title': title.trim(),
      'participantUsernames': participantUsernames,
    });
    final conversation = result['conversation'];
    if (conversation is! Map<String, dynamic> || conversation['id'] is! String) {
      throw const ChatApiException('The server returned an invalid group conversation.');
    }
    return conversation['id'] as String;
  }

  Future<Map<String, dynamic>> updateConversationPreferences(String conversationId, {bool? archived, String? mutedUntil, bool? pinned, bool clearMute = false}) async {
    final result = await _request('PATCH', '/conversations/${Uri.encodeComponent(conversationId)}/preferences', body: {
      if (archived != null) 'archived': archived,
      if (pinned != null) 'pinned': pinned,
      if (mutedUntil != null || clearMute) 'mutedUntil': mutedUntil,
    });
    final preferences = result['preferences'];
    if (preferences is! Map<String, dynamic>) throw const ChatApiException('The server returned invalid conversation preferences.');
    return preferences;
  }

  Future<void> updateGroupTitle(String conversationId, String title) async {
    await _request('PATCH', '/conversations/${Uri.encodeComponent(conversationId)}/group',
      body: {'title': title.trim()});
  }

  Future<void> addGroupMembers(String conversationId, List<String> usernames) async {
    await _request('POST', '/conversations/${Uri.encodeComponent(conversationId)}/members',
      body: {'usernames': usernames});
  }

  Future<void> updateGroupMemberRole(String conversationId, String username, String role) async {
    if (role != 'ADMIN' && role != 'MEMBER') {
      throw const ChatApiException('Unsupported group member role.');
    }
    await _request('PATCH',
      '/conversations/${Uri.encodeComponent(conversationId)}/members/${Uri.encodeComponent(username)}/role',
      body: {'role': role});
  }

  Future<void> removeGroupMember(String conversationId, String username) async {
    await _request('DELETE',
      '/conversations/${Uri.encodeComponent(conversationId)}/members/${Uri.encodeComponent(username)}');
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

  /// Returns a usable access token for a new realtime handshake.
  /// Refreshes shortly before expiry so reconnects never reuse a stale JWT.
  Future<String?> realtimeAccessToken({Duration refreshSkew = const Duration(seconds: 60)}) async {
    var token = await tokenStore.read();
    if (token == null || token.isEmpty) return null;
    var expiry = _jwtExpiry(token);
    if (expiry == null) return null;
    if (expiry.isAfter(DateTime.now().toUtc().add(refreshSkew))) return token;
    try {
      await _rotateRefreshToken();
    } on ChatApiException catch (error) {
      if (!error.retryable) return null;
    }
    token = await tokenStore.read();
    if (token == null || token.isEmpty) return null;
    expiry = _jwtExpiry(token);
    if (expiry == null || !expiry.isAfter(DateTime.now().toUtc().add(const Duration(seconds: 5)))) return null;
    return token;
  }

  DateTime? _jwtExpiry(String token) {
    try {
      final parts = token.split('.');
      if (parts.length != 3) return null;
      final payload = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))));
      if (payload is! Map<String, dynamic> || payload['exp'] is! num) return null;
      return DateTime.fromMillisecondsSinceEpoch(((payload['exp'] as num) * 1000).round(), isUtc: true);
    } catch (_) {
      return null;
    }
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
      if (result.statusCode == 401 || result.statusCode == 403) {
        await tokenStore.clear();
        return false;
      }
      if (result.statusCode < 200 || result.statusCode >= 300) {
        _decodeResponse(result);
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
    } on ChatApiException catch (error) {
      if (error.retryable) rethrow;
      await tokenStore.clear();
      return false;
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
      if (method == 'PATCH') {
        return await _client.patch(uri, headers: headers, body: jsonEncode(body))
          .timeout(const Duration(seconds: 20));
      }
      if (method == 'PUT') {
        return await _client.put(uri, headers: headers, body: jsonEncode(body))
          .timeout(const Duration(seconds: 20));
      }
      if (method == 'DELETE') {
        return await _client.delete(uri, headers: headers)
          .timeout(const Duration(seconds: 20));
      }
      return await _client.get(uri, headers: headers)
        .timeout(const Duration(seconds: 20));
    } on ChatApiException {
      rethrow;
    } catch (_) {
      throw const ChatApiException(
        'Could not reach Chat. Check your connection and API address.',
        retryable: true,
      );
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
      throw ChatApiException(readable,
        retryable: response.statusCode == 429 || response.statusCode >= 500);
    }
    if (decoded is! Map<String, dynamic>) {
      throw const ChatApiException('The server returned an unexpected response.');
    }
    return decoded;
  }

  void dispose() => _client.close();
}
