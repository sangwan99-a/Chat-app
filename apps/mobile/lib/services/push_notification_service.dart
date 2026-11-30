import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'chat_api.dart';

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
  ChatApi? _boundApi;
  String? _boundDeviceId;
  String? _boundPlatform;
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
      messaging.onTokenRefresh.listen((token) async {
        _latestToken = token;
        await _uploadBoundToken();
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

  /// Binds FCM to an already registered Chat device. Call only after the
  /// authenticated device has completed cryptographic identity registration.
  Future<void> bindRegisteredDevice({required ChatApi api, required String deviceId}) async {
    final id = deviceId.trim();
    if (id.isEmpty) throw ArgumentError.value(deviceId, 'deviceId', 'Must not be empty');
    if (!_initialized || _latestToken == null || _latestToken!.isEmpty) {
      throw StateError('Push notifications are not initialized or no FCM token is available.');
    }
    _boundApi = api;
    _boundDeviceId = id;
    _boundPlatform = defaultTargetPlatform == TargetPlatform.iOS ? 'IOS' : 'ANDROID';
    await _uploadBoundToken(propagateError: true);
  }

  Future<void> _uploadBoundToken({bool propagateError = false}) async {
    final api = _boundApi;
    final deviceId = _boundDeviceId;
    final token = _latestToken;
    final platform = _boundPlatform;
    if (api == null || deviceId == null || token == null || token.isEmpty || platform == null) return;
    try {
      await api.registerPushToken(deviceId: deviceId, token: token, platform: platform);
    } catch (_) {
      // Background refresh is best-effort; an explicit bind surfaces errors.
      if (propagateError) rethrow;
    }
  }

  /// Clears the server association before dropping the local binding.
  Future<void> unbindRegisteredDevice() async {
    final api = _boundApi;
    final deviceId = _boundDeviceId;
    if (api != null && deviceId != null) await api.clearPushToken(deviceId);
    _boundApi = null;
    _boundDeviceId = null;
    _boundPlatform = null;
  }
}
