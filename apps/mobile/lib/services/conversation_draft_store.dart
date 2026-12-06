import 'package:flutter_secure_storage/flutter_secure_storage.dart';

abstract interface class SecureKeyValueStore {
  Future<String?> read({required String key});
  Future<void> write({required String key, required String value});
  Future<void> delete({required String key});
}

class _PlatformSecureKeyValueStore implements SecureKeyValueStore {
  _PlatformSecureKeyValueStore(this.storage);
  final FlutterSecureStorage storage;

  @override
  Future<String?> read({required String key}) => storage.read(key: key);

  @override
  Future<void> write({required String key, required String value}) =>
      storage.write(key: key, value: value);

  @override
  Future<void> delete({required String key}) => storage.delete(key: key);
}

abstract interface class ConversationDraftStore {
  Future<String?> read(String conversationId);
  Future<void> save(String conversationId, String text);
  Future<void> clear(String conversationId);
}

/// Stores unsent draft text only in the platform secure-storage facility.
/// Drafts are local to one app installation and are never uploaded to the API.
class SecureConversationDraftStore implements ConversationDraftStore {
  SecureConversationDraftStore({SecureKeyValueStore? storage})
      : _storage = storage ??
            _PlatformSecureKeyValueStore(const FlutterSecureStorage());

  final SecureKeyValueStore _storage;
  static const int maximumDraftLength = 4000;

  String _key(String conversationId) {
    if (conversationId.trim().isEmpty) {
      throw ArgumentError.value(conversationId, 'conversationId');
    }
    return 'chat.draft.$conversationId';
  }

  @override
  Future<String?> read(String conversationId) =>
      _storage.read(key: _key(conversationId));

  @override
  Future<void> save(String conversationId, String text) async {
    if (text.length > maximumDraftLength) {
      throw ArgumentError.value(text.length, 'text', 'Draft is too long.');
    }
    final key = _key(conversationId);
    if (text.trim().isEmpty) {
      await _storage.delete(key: key);
      return;
    }
    await _storage.write(key: key, value: text);
  }

  @override
  Future<void> clear(String conversationId) =>
      _storage.delete(key: _key(conversationId));
}
