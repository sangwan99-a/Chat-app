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
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      expect(body['identifier'], 'sahil');
      expect(body['password'], 'a-very-long-password');
      expect(body['installationLabel'], 'Chat app');
      expect(body['installationId'], matches(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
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

  test('installation listing and revocation use authenticated endpoints', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.headers['Authorization'], 'Bearer access-token');
      if (request.method == 'GET') {
        expect(request.url.path, '/api/v1/installations/me');
        return jsonResponse(200, {'installations': [{'id': 'installation-1'}]});
      }
      expect(request.method, 'DELETE');
      expect(request.url.path, '/api/v1/installations/installation-1');
      return jsonResponse(200, {'revoked': true});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    expect((await api.installations()).single['id'], 'installation-1');
    await api.revokeInstallation('installation-1');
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

  test('device registration sends public key material to the authenticated endpoint', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/devices');
      expect(request.headers['Authorization'], 'Bearer access-token');
      expect(jsonDecode(request.body), {
        'deviceLabel': 'Android phone',
        'identityKey': 'aWRlbnRpdHk=',
        'signedPreKey': 'c2lnbmVk',
        'signedPreKeyId': 7,
        'signedPreKeySignature': 'c2lnbmF0dXJl',
        'oneTimePreKeys': [{'keyId': 8, 'publicKey': 'b25lLXRpbWU='}],
      });
      return jsonResponse(201, {'device': {'id': 'device-1'}});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    final device = await api.registerDevice(
      deviceLabel: 'Android phone',
      identityKey: 'aWRlbnRpdHk=',
      signedPreKey: 'c2lnbmVk',
      signedPreKeyId: 7,
      signedPreKeySignature: 'c2lnbmF0dXJl',
      oneTimePreKeys: [{'keyId': 8, 'publicKey': 'b25lLXRpbWU='}],
    );

    expect(device['id'], 'device-1');
    api.dispose();
  });

  test('device listing and public key bundle retrieval decode collections', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/devices/me')) {
        return jsonResponse(200, {'devices': [{'id': 'device-1'}]});
      }
      expect(request.url.path, '/api/v1/keys/alice');
      return jsonResponse(200, {'username': 'alice', 'devices': [
        {'id': 'device-2', 'identityKey': 'cHVibGlj'}
      ]});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    expect((await api.devices()).single['id'], 'device-1');
    expect((await api.keyBundles('alice')).single['identityKey'], 'cHVibGlj');
    api.dispose();
  });

  test('device revocation uses the authenticated device endpoint', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.method, 'DELETE');
      expect(request.url.path, '/api/v1/devices/device-1');
      expect(request.headers['Authorization'], 'Bearer access-token');
      return jsonResponse(200, {'revoked': true});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await api.revokeDevice('device-1');
    api.dispose();
  });

  test('one-time prekey replenishment uses an authenticated device-scoped endpoint', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/devices/device-1/one-time-prekeys');
      expect(request.headers['Authorization'], 'Bearer access-token');
      expect(jsonDecode(request.body), {'oneTimePreKeys': [
        {'keyId': 9, 'publicKey': 'cHVibGlj'}
      ]});
      return jsonResponse(201, {'uploaded': 1, 'remaining': 10});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    final result = await api.uploadOneTimePreKeys(deviceId: 'device-1',
      oneTimePreKeys: [{'keyId': 9, 'publicKey': 'cHVibGlj'}]);

    expect(result['remaining'], 10);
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
)));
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

  test('device registration sends public key material to the authenticated endpoint', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/devices');
      expect(request.headers['Authorization'], 'Bearer access-token');
      expect(jsonDecode(request.body), {
        'deviceLabel': 'Android phone',
        'identityKey': 'aWRlbnRpdHk=',
        'signedPreKey': 'c2lnbmVk',
        'signedPreKeyId': 7,
        'signedPreKeySignature': 'c2lnbmF0dXJl',
        'oneTimePreKeys': [{'keyId': 8, 'publicKey': 'b25lLXRpbWU='}],
      });
      return jsonResponse(201, {'device': {'id': 'device-1'}});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    final device = await api.registerDevice(
      deviceLabel: 'Android phone',
      identityKey: 'aWRlbnRpdHk=',
      signedPreKey: 'c2lnbmVk',
      signedPreKeyId: 7,
      signedPreKeySignature: 'c2lnbmF0dXJl',
      oneTimePreKeys: [{'keyId': 8, 'publicKey': 'b25lLXRpbWU='}],
    );

    expect(device['id'], 'device-1');
    api.dispose();
  });

  test('device listing and public key bundle retrieval decode collections', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/devices/me')) {
        return jsonResponse(200, {'devices': [{'id': 'device-1'}]});
      }
      expect(request.url.path, '/api/v1/keys/alice');
      return jsonResponse(200, {'username': 'alice', 'devices': [
        {'id': 'device-2', 'identityKey': 'cHVibGlj'}
      ]});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    expect((await api.devices()).single['id'], 'device-1');
    expect((await api.keyBundles('alice')).single['identityKey'], 'cHVibGlj');
    api.dispose();
  });

  test('device revocation uses the authenticated device endpoint', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.method, 'DELETE');
      expect(request.url.path, '/api/v1/devices/device-1');
      expect(request.headers['Authorization'], 'Bearer access-token');
      return jsonResponse(200, {'revoked': true});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    await api.revokeDevice('device-1');
    api.dispose();
  });

  test('one-time prekey replenishment uses an authenticated device-scoped endpoint', () async {
    final store = MemoryTokenStore()..token = 'access-token';
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      expect(request.url.path, '/api/v1/devices/device-1/one-time-prekeys');
      expect(request.headers['Authorization'], 'Bearer access-token');
      expect(jsonDecode(request.body), {'oneTimePreKeys': [
        {'keyId': 9, 'publicKey': 'cHVibGlj'}
      ]});
      return jsonResponse(201, {'uploaded': 1, 'remaining': 10});
    });
    final api = ChatApi(client: client, tokenStore: store,
      baseUrl: 'https://chat.example/api/v1');

    final result = await api.uploadOneTimePreKeys(deviceId: 'device-1',
      oneTimePreKeys: [{'keyId': 9, 'publicKey': 'cHVibGlj'}]);

    expect(result['remaining'], 10);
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
