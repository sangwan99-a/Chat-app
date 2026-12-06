import 'package:flutter_test/flutter_test.dart';
import 'package:chat/main.dart';
import 'package:chat/services/chat_api.dart';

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
  testWidgets('shows sign-in when no session exists', (tester) async {
    final api = ChatApi(tokenStore: MemoryTokenStore());
    await tester.pumpWidget(ChatApp(api: api));
    await tester.pumpAndSettle();
    expect(find.text('Welcome back'), findsOneWidget);
    expect(find.text('Sign in'), findsOneWidget);
    expect(find.text('New to Chat? Create an account'), findsOneWidget);
    api.dispose();
  });

  testWidgets('registration form displays account fields', (tester) async {
    final api = ChatApi(tokenStore: MemoryTokenStore());
    await tester.pumpWidget(ChatApp(api: api));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New to Chat? Create an account'));
    await tester.pumpAndSettle();
    expect(find.text('Create your account'), findsOneWidget);
    expect(find.text('Display name'), findsOneWidget);
    expect(find.text('Email (optional)'), findsOneWidget);
    api.dispose();
  });
}
