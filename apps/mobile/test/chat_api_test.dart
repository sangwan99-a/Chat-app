import 'dart:convert';

import 'package:chat/services/chat_api.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

class MemoryTokenStore implements RefreshTokenStore {
  String? token;
  String? refreshToken;
  @override
  Future<String?> read() async => token;
  @override
  Future<void> write(String value) async { token = value; }
  @override
  Future<String?> readRefresh() async => refreshToken;
  @override
  Future<void> writeRefresh(String value) async { refreshToken = value; }
  @override
  Future<void> clear() async { token = null; refreshToken = null; }
}

http.Response jsonResponse(int status, Map<String, dynamic> body) =>
    http.Response(jsonEncode(body), status,
      headers: {'content-type': 'application/json'});

void main() {
  test('login persists both access and refresh tokens', () async {
    final store = MemoryTokenStore();
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/auth/login');
      expect(jsonDecode(request.body), {
        'identifier': 'sahil',
        'password': 'a-very-long-password',
      });
      return jsonResponse(200, {
        'accessToken': 'access-1',
        'refreshToken': 'refresh-1',
        'tokenType': 'Bearer',
        'expiresIn': 900,
        'user': {'id': 'user-1', 'username': 'sahil'},
      });
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await api.login(identifier: 'sahil', password: 'a-very-long-password');

    expect(store.token, 'access-1');
    expect(store.refreshToken, 'refresh-1');
    api.dispose();
  });

  test('conversation requests include the saved bearer token', () async {
    final store = MemoryTokenStore()..token = 'saved-token';
    final client = MockClient((request) async {
      expect(request.headers['Authorization'], 'Bearer saved-token');
      return jsonResponse(200, {'conversations': []});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    expect(await api.conversations(), isEmpty);
    api.dispose();
  });

  test('message history uses the before cursor and returns envelopes', () async {
    final store = MemoryTokenStore()..token = 'saved-token';
    final client = MockClient((request) async {
      expect(request.url.path, '/api/v1/conversations/conversation-1/messages');
      expect(request.url.queryParameters['before'], 'message-older');
      return jsonResponse(200, {
        'messages': [
          {'id': 'message-newer', 'kind': 'TEXT', 'ciphertext': 'Y2lwaGVydGV4dA=='}
        ],
        'nextCursor': null,
      });
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    final messages = await api.messages('conversation-1', before: 'message-older');

    expect(messages.single['ciphertext'], 'Y2lwaGVydGV4dA==');
    api.dispose();
  });

  test('push token registration and removal use authenticated device endpoints', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final calls = <http.Request>[];
    final client = MockClient((request) async {
      calls.add(request);
      return http.Response('', 204);
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await api.registerPushToken(deviceId: 'device-1', token: 'fcm-token', platform: 'ANDROID');
    await api.clearPushToken('device-1');

    expect(calls[0].method, 'POST');
    expect(calls[0].url.path, '/api/v1/devices/device-1/push-token');
    expect(jsonDecode(calls[0].body), {'token': 'fcm-token', 'platform': 'ANDROID'});
    expect(calls[1].method, 'DELETE');
    expect(calls[1].headers['Authorization'], 'Bearer access-token');
    api.dispose();
  });

  test('read receipts use the authenticated conversation message endpoint', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/conversations/conversation-1/messages/message-1/receipt');
      expect(request.headers['Authorization'], 'Bearer access-token');
      expect(jsonDecode(request.body), {'status': 'read'});
      return jsonResponse(200, {'receipt': {'messageId': 'message-1', 'readAt': '2026-11-30T10:00:00Z'}});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await api.recordReceipt(conversationId: 'conversation-1',
      messageId: 'message-1', status: 'read');
    api.dispose();
  });

  test('expired access token is refreshed and the request is retried once', () async {
    final store = MemoryTokenStore()
      ..token = 'expired-access'
      ..refreshToken = 'refresh-1';
    var protectedCalls = 0;
    var refreshCalls = 0;
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/auth/refresh')) {
        refreshCalls++;
        expect(jsonDecode(request.body)['refreshToken'], 'refresh-1');
        return jsonResponse(200, {
          'accessToken': 'access-2',
          'refreshToken': 'refresh-2',
          'tokenType': 'Bearer',
          'expiresIn': 900,
        });
      }
      protectedCalls++;
      if (request.headers['authorization'] == 'Bearer expired-access') {
        return jsonResponse(401, {'message': 'Expired'});
      }
      expect(request.headers['authorization'], 'Bearer access-2');
      return jsonResponse(200, {'user': {'id': 'user-1'}});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    final result = await api.me();

    expect(result['user']['id'], 'user-1');
    expect(refreshCalls, 1);
    expect(protectedCalls, 2);
    expect(store.token, 'access-2');
    expect(store.refreshToken, 'refresh-2');
    api.dispose();
  });

  test('failed refresh clears both saved tokens', () async {
    final store = MemoryTokenStore()
      ..token = 'expired-access'
      ..refreshToken = 'revoked-refresh';
    final client = MockClient((_) async => jsonResponse(401, {'message': 'Invalid'}));
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await expectLater(api.me(), throwsA(isA<ChatApiException>()));
    expect(store.token, isNull);
    expect(store.refreshToken, isNull);
    api.dispose();
  });

  test('unauthorized response without a refresh store clears access token', () async {
    final store = _LegacyTokenStore()..token = 'expired-token';
    final client = MockClient((_) async => jsonResponse(401, {'message': 'Unauthorized'}));
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await expectLater(api.me(), throwsA(isA<ChatApiException>()));
    expect(store.token, isNull);
    api.dispose();
  });
}

class _LegacyTokenStore implements TokenStore {
  String? token;
  @override
  Future<String?> read() async => token;
  @override
  Future<void> write(String value) async { token = value; }
  @override
  Future<void> clear() async { token = null; }
}
