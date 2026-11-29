import 'dart:convert';

import 'package:chat/services/chat_api.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

class MemoryTokenStore implements TokenStore {
  String? token;
  @override
  Future<String?> read() async => token;
  @override
  Future<void> write(String value) async { token = value; }
  @override
  Future<void> clear() async { token = null; }
}

void main() {
  test('login stores the access token returned by the API', () async {
    final store = MemoryTokenStore();
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/auth/login');
      expect(jsonDecode(request.body), {
        'identifier': 'sahil',
        'password': 'a-very-long-password',
      });
      return http.Response(jsonEncode({
        'accessToken': 'test-access-token',
        'tokenType': 'Bearer',
        'expiresIn': 900,
        'user': {'id': 'user-1', 'username': 'sahil'},
      }), 200);
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await api.login(identifier: 'sahil', password: 'a-very-long-password');

    expect(store.token, 'test-access-token');
    api.dispose();
  });

  test('conversation requests include the saved bearer token', () async {
    final store = MemoryTokenStore()..token = 'saved-token';
    final client = MockClient((request) async {
      expect(request.headers['Authorization'], 'Bearer saved-token');
      return http.Response(jsonEncode({'conversations': []}), 200);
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
      return http.Response(jsonEncode({
        'messages': [
          {'id': 'message-newer', 'kind': 'TEXT', 'ciphertext': 'Y2lwaGVydGV4dA=='}
        ],
        'nextCursor': null,
      }), 200);
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    final messages = await api.messages('conversation-1', before: 'message-older');

    expect(messages.single['ciphertext'], 'Y2lwaGVydGV4dA==');
    api.dispose();
  });

  test('unauthorized responses clear the saved token', () async {
    final store = MemoryTokenStore()..token = 'expired-token';
    final client = MockClient((_) async =>
      http.Response(jsonEncode({'statusCode': 401, 'message': 'Unauthorized'}), 401));
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await expectLater(api.me(), throwsA(isA<ChatApiException>()));
    expect(store.token, isNull);
    api.dispose();
  });
}
