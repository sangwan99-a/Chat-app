import 'package:chat/services/conversation_draft_store.dart';
import 'package:flutter_test/flutter_test.dart';

class MemorySecureKeyValueStore implements SecureKeyValueStore {
  final Map<String, String> values = {};

  @override
  Future<String?> read({required String key}) async => values[key];

  @override
  Future<void> write({required String key, required String value}) async {
    values[key] = value;
  }

  @override
  Future<void> delete({required String key}) async {
    values.remove(key);
  }
}

void main() {
  late MemorySecureKeyValueStore storage;
  late SecureConversationDraftStore drafts;

  setUp(() {
    storage = MemorySecureKeyValueStore();
    drafts = SecureConversationDraftStore(storage: storage);
  });

  test('stores and restores drafts under conversation-scoped secure keys', () async {
    await drafts.save('conversation-a', 'A private unsent note');
    await drafts.save('conversation-b', 'Another draft');

    expect(await drafts.read('conversation-a'), 'A private unsent note');
    expect(await drafts.read('conversation-b'), 'Another draft');
    expect(storage.values.keys, containsAll([
      'chat.draft.conversation-a',
      'chat.draft.conversation-b',
    ]));
  });

  test('clearing one draft does not affect another conversation', () async {
    await drafts.save('conversation-a', 'Keep this');
    await drafts.save('conversation-b', 'Remove this');

    await drafts.clear('conversation-b');

    expect(await drafts.read('conversation-a'), 'Keep this');
    expect(await drafts.read('conversation-b'), isNull);
  });

  test('saving whitespace removes the stored draft', () async {
    await drafts.save('conversation-a', 'Draft');
    await drafts.save('conversation-a', '  \n  ');
    expect(await drafts.read('conversation-a'), isNull);
  });

  test('rejects oversized drafts and invalid conversation identifiers', () async {
    await expectLater(
      drafts.save('conversation-a', 'x' * 4001),
      throwsArgumentError,
    );
    await expectLater(drafts.read('  '), throwsArgumentError);
    expect(storage.values, isEmpty);
  });
}
