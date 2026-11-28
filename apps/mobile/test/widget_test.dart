import 'package:flutter_test/flutter_test.dart';
import 'package:chat/main.dart';

void main() {
  testWidgets('Chat home displays the empty conversation state', (tester) async {
    await tester.pumpWidget(const ChatApp());

    expect(find.text('Chat'), findsOneWidget);
    expect(find.text('Messages'), findsOneWidget);
    expect(find.text('Your chats will appear here'), findsOneWidget);
    expect(find.text('New chat'), findsOneWidget);
  });
}
