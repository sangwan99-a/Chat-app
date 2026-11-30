import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

@pragma('vm:entry-point')
Future<void> chatFirebaseBackgroundHandler(RemoteMessage message) async {
  if (kIsWeb || !(defaultTargetPlatform == TargetPlatform.android ||
      defaultTargetPlatform == TargetPlatform.iOS)) return;
  try {
    await Firebase.initializeApp();
    await _ChatLocalNotifications.initialize();
    await _ChatLocalNotifications.showGenericMessage();
  } catch (_) {
    // Firebase is optional until platform configuration is supplied.
  }
}

class _ChatLocalNotifications {
  static final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();
  static const AndroidNotificationChannel _channel = AndroidNotificationChannel(
    'chat_messages', 'Chat messages',
    description: 'Alerts for new Chat messages.',
    importance: Importance.high,
  );

  static Future<void> initialize() async {
    const settings = InitializationSettings(
      android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      iOS: DarwinInitializationSettings(),
    );
    await _plugin.initialize(settings);
    await _plugin
        .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>()
        ?.createNotificationChannel(_channel);
  }

  static Future<void> showGenericMessage() async {
    await _plugin.show(
      DateTime.now().millisecondsSinceEpoch ~/ 1000,
      'New message',
      'Open Chat to view your message.',
      const NotificationDetails(
        android: AndroidNotificationDetails(
          'chat_messages', 'Chat messages',
          channelDescription: 'Alerts for new Chat messages.',
          importance: Importance.high,
          priority: Priority.high,
        ),
        iOS: DarwinNotificationDetails(),
      ),
    );
  }
}

class PushNotificationService {
  PushNotificationService._();
  static final PushNotificationService instance = PushNotificationService._();

  bool _initialized = false;
  String? _latestToken;
  String? get latestToken => _latestToken;

  Future<bool> initialize() async {
    if (_initialized) return true;
    // FCM client SDK support and native configuration are currently enabled
    // only for Android and iOS. Web needs generated FirebaseOptions and a
    // service worker; desktop push is a separate platform integration.
    if (kIsWeb || !(defaultTargetPlatform == TargetPlatform.android ||
        defaultTargetPlatform == TargetPlatform.iOS)) return false;

    try {
      await Firebase.initializeApp();
      await _ChatLocalNotifications.initialize();
      FirebaseMessaging.onBackgroundMessage(chatFirebaseBackgroundHandler);
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(alert: true, badge: true, sound: true);
      _latestToken = await messaging.getToken();
      messaging.onTokenRefresh.listen((token) {
        _latestToken = token;
      });
      FirebaseMessaging.onMessage.listen((_) {
        // Push data intentionally contains no message body or ciphertext.
        _ChatLocalNotifications.showGenericMessage();
      });
      _initialized = true;
      return true;
    } catch (_) {
      // No google-services.json / GoogleService-Info.plist yet: keep the app
      // usable without push until the project configuration is added.
      return false;
    }
  }
}
