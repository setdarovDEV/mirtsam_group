import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:web_socket_channel/web_socket_channel.dart';

import 'device_service.dart';

/// WebSocket client with exponential-backoff reconnect and PING/PONG.
/// Emits server events to [onEvent]; the player decides what to do.
class SocketService {
  final DeviceService device;
  final void Function(String event, Map<String, dynamic> payload) onEvent;
  final void Function(bool connected)? onConnectionChange;

  WebSocketChannel? _channel;
  Timer? _reconnectTimer;
  Timer? _heartbeatTimer;
  int _attempt = 0;
  bool _disposed = false;
  bool _connected = false;
  DateTime? _lastServerMsg;

  SocketService({required this.device, required this.onEvent, this.onConnectionChange});

  bool get isConnected => _connected;

  void connect() {
    if (_disposed) return;
    _reconnectTimer?.cancel();
    _heartbeatTimer?.cancel();
    // Eski kanalning referencesini nullga tushiramiz — lekin YOPMAYMIZ.
    // Eski kanalni Flutter tomoni yopsa backend "offline" yozuvini yangi "online"dan
    // KEYIN commit qilishi mumkin (race condition). Buning o'rniga serverga yangi
    // ulanish yuboramiz — server eski ulanishni o'zi yopadi (connect_panel ichida),
    // va disconnect_panel(ws_old) is ws_new bo'lgani uchun False qaytaradi →
    // set_panel_status(offline) CHAQIRILMAYDI.
    _channel = null;

    try {
      final ch = WebSocketChannel.connect(Uri.parse(device.wsUrl));
      _channel = ch;

      ch.ready.then((_) {
        if (_disposed || _channel != ch) return;
        _attempt = 0;
        _connected = true;
        _lastServerMsg = DateTime.now();
        onConnectionChange?.call(true);
        _startHeartbeat();
      }).catchError((_) {
        if (!_disposed && _channel == ch) _scheduleReconnect();
      });

      ch.stream.listen(
        (raw) {
          // Eskisi bo'lishi mumkin — yangi ulanish allaqachon o'rnatilgan bo'lsa o'tkazib yubor
          if (_channel != ch) return;
          _lastServerMsg = DateTime.now();
          final msg = jsonDecode(raw as String) as Map<String, dynamic>;
          final event = msg['event'] as String? ?? '';
          final payload = Map<String, dynamic>.from(msg['payload'] as Map? ?? {});
          if (event == 'PING') {
            send('PONG', {'timestamp': DateTime.now().toIso8601String()});
          }
          onEvent(event, payload);
        },
        onDone: () {
          if (_channel == ch) _scheduleReconnect();
        },
        onError: (_) {
          if (_channel == ch) _scheduleReconnect();
        },
        cancelOnError: true,
      );
    } catch (_) {
      _scheduleReconnect();
    }
  }

  /// Faqat uzilgan bo'lsa darhol qayta ulanadi (backoff kutilmaydi).
  /// Agar hali ulanib turgan bo'lsa — chaqirilmaydi (race condition oldini olish uchun).
  void reconnectNow() {
    if (_disposed || _connected) return;
    _attempt = 0;
    _reconnectTimer?.cancel();
    connect();
  }

  /// Dastur fondan qaytganda chaqiriladi: uzilgan bo'lsa darhol ulaydi;
  /// "ulangan" ko'rinsa-da server uzoq jim bo'lsa (yarim ochiq soket —
  /// tarmoq almashgan, Wi-Fi uzilgan) majburan yangi ulanish ochadi.
  void nudge() {
    if (_disposed) return;
    if (!_connected) {
      reconnectNow();
      return;
    }
    final last = _lastServerMsg;
    if (last != null && DateTime.now().difference(last) > const Duration(seconds: 40)) {
      _attempt = 0;
      connect();
    } else {
      send('STATUS', {'status': 'playing'});
    }
  }

  void _scheduleReconnect() {
    if (_disposed) return;
    _setDisconnected();
    final delay = Duration(seconds: min(30, pow(2, _attempt++).toInt()));
    _reconnectTimer = Timer(delay, connect);
  }

  void _setDisconnected() {
    _heartbeatTimer?.cancel();
    _reconnectTimer?.cancel();
    if (_connected) {
      _connected = false;
      onConnectionChange?.call(false);
    }
  }

  void _startHeartbeat() {
    _heartbeatTimer?.cancel();
    // Har 25 sekundda STATUS yuboramiz — backend last_ping'ni yangilaydi
    // va dead socket'ni aniqlashga yordam beradi
    _heartbeatTimer = Timer.periodic(const Duration(seconds: 25), (_) {
      if (!_connected) return;
      final last = _lastServerMsg;
      if (last != null && DateTime.now().difference(last) > const Duration(seconds: 80)) {
        // Server har 25s PING yuboradi; 80s jimlik = yarim ochiq ulanish.
        // TCP xato bermaydi, shuning uchun o'zimiz majburan qayta ulanamiz.
        _attempt = 0;
        connect();
        return;
      }
      send('STATUS', {'status': 'playing'});
    });
  }

  void send(String event, Map<String, dynamic> payload) {
    try {
      _channel?.sink.add(jsonEncode({'event': event, 'payload': payload}));
    } catch (_) {/* offline */}
  }

  void reportMediaStarted(String mediaId) =>
      send('MEDIA_STARTED', {'media_id': mediaId, 'timestamp': DateTime.now().toIso8601String()});

  void reportError(String code, String message) => send('ERROR', {'code': code, 'message': message});

  void reportStatus({required String appVersion}) =>
      send('STATUS', {'status': 'playing', 'app_version': appVersion});

  void dispose() {
    _disposed = true;
    _reconnectTimer?.cancel();
    _heartbeatTimer?.cancel();
    _channel?.sink.close();
  }
}
