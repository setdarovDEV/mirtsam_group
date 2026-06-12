import 'dart:ui';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:uuid/uuid.dart';

/// Holds device identity + registration with the backend.
/// device_id is generated once and persisted in secure storage + Hive backup.
/// Hive backup ensures device_id survives if Android Keystore becomes
/// temporarily inaccessible (force-kill, reboot, OEM quirks).
class DeviceService {
  static const _storage = FlutterSecureStorage();
  Box? _prefs; // non-secret fallback (Hive)

  String? deviceId;
  String? deviceSecret;
  String? serverUrl;
  String? kioskPasswordHash;
  String locale = 'uz';
  String orientation = 'landscape';

  Future<void> load() async {
    // Hive must be initialised before this (done by mediaCache.init() in main).
    _prefs = await Hive.openBox('device_prefs');

    // Secure storage is primary; Hive is fallback for non-secret fields.
    deviceId = await _storage.read(key: 'device_id') ?? _prefs!.get('device_id') as String?;
    deviceSecret = await _storage.read(key: 'device_secret');
    serverUrl = await _storage.read(key: 'server_url') ?? _prefs!.get('server_url') as String?;
    kioskPasswordHash = await _storage.read(key: 'kiosk_password_hash');
    locale = await _storage.read(key: 'locale') ?? _prefs!.get('locale') as String? ?? 'uz';
    orientation = await _storage.read(key: 'orientation') ?? _prefs!.get('orientation') as String? ?? 'landscape';

    // Seed Hive backup from secure storage on first run of updated APK.
    // Existing installations have no Hive data yet; this ensures backup is
    // populated immediately so subsequent restarts survive Keystore failures.
    if (deviceId != null) await _prefs!.put('device_id', deviceId!);
    if (serverUrl != null) await _prefs!.put('server_url', serverUrl!);
    if (locale != 'uz') await _prefs!.put('locale', locale);
    if (orientation != 'landscape') await _prefs!.put('orientation', orientation);
  }

  Future<void> saveLocale(String code) async {
    locale = code;
    await _storage.write(key: 'locale', value: code);
    await _prefs?.put('locale', code);
  }

  // deviceSecret is not required: if missing it is recovered via reAuth().
  bool get isConfigured => serverUrl != null && deviceId != null;

  Future<void> saveServerUrl(String url) async {
    serverUrl = url.replaceAll(RegExp(r'/+$'), '');
    await _storage.write(key: 'server_url', value: serverUrl);
    await _prefs?.put('server_url', serverUrl);
  }

  Future<void> updateKioskHash(String hash) async {
    kioskPasswordHash = hash;
    await _storage.write(key: 'kiosk_password_hash', value: hash);
  }

  Future<void> saveOrientation(String value) async {
    orientation = value;
    await _storage.write(key: 'orientation', value: value);
    await _prefs?.put('orientation', value);
  }

  String get wsUrl {
    final base = serverUrl!.replaceFirst('https://', 'wss://').replaceFirst('http://', 'ws://');
    return '$base/ws/panel/$deviceId?secret=${deviceSecret ?? ''}';
  }

  Future<void> _postRegister() async {
    final info = await DeviceInfoPlugin().androidInfo;
    final size = PlatformDispatcher.instance.views.first.physicalSize;

    final dio = Dio(BaseOptions(baseUrl: serverUrl!, connectTimeout: const Duration(seconds: 10)));
    final resp = await dio.post('/api/v1/panels/register', data: {
      'device_id': deviceId,
      'model': '${info.manufacturer} ${info.model}',
      'os_version': 'Android ${info.version.release}',
      'screen_width': size.width.toInt(),
      'screen_height': size.height.toInt(),
      'app_version': '1.0.0',
    });

    deviceSecret = resp.data['device_secret'] as String;
    kioskPasswordHash = resp.data['kiosk_password_hash'] as String;
    await _storage.write(key: 'device_secret', value: deviceSecret);
    await _storage.write(key: 'kiosk_password_hash', value: kioskPasswordHash);
  }

  /// POST /panels/register — idempotent, safe to call on every boot.
  Future<void> register() async {
    deviceId ??= const Uuid().v4();
    await _storage.write(key: 'device_id', value: deviceId);
    await _prefs?.put('device_id', deviceId); // Hive backup
    await _postRegister();
  }

  /// Re-register with the existing device_id to recover a lost deviceSecret.
  /// The backend derives device_secret deterministically (HMAC), so the same
  /// device_id always yields the same secret — no new panel entry is created.
  Future<void> reAuth() async {
    if (deviceId == null || serverUrl == null) return;
    await _postRegister();
  }
}
