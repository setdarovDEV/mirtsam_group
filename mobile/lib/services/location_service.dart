import 'package:geolocator/geolocator.dart';
import 'package:hive_flutter/hive_flutter.dart';

/// Qurilmaning aniq joylashuvini (GPS / Wi-Fi tarmoq) olish.
/// Ruxsat yo'q yoki joylashuv xizmati o'chiq bo'lsa null qaytaradi —
/// bu holda server IP'dan taxminiy joylashuvni ishlatadi.
///
/// Oxirgi muvaffaqiyatli GPS pozitsiyasi Hive'da keshlanadi —
/// GPS vaqtincha ishlamasa ham oxirgi ma'lum koordinatalar yuboriladi.
class LocationService {
  static const _boxName = 'location_cache';
  static const _keyLat = 'lat';
  static const _keyLng = 'lng';
  static const _keyAccuracy = 'accuracy';
  static const _keyTs = 'ts';

  /// Setup paytida chaqiriladi — ruxsat dialogini ko'rsatishi mumkin
  /// (kiosk rejimida dialog faqat shu interaktiv bosqichda xavfsiz).
  static Future<void> ensurePermission() async {
    try {
      var p = await Geolocator.checkPermission();
      if (p == LocationPermission.denied) {
        await Geolocator.requestPermission();
      }
    } catch (_) {/* GPS moduli yo'q qurilmalar (TV box) */}
  }

  /// Avval oxirgi ma'lum pozitsiya (tez), bo'lmasa joriy pozitsiya.
  /// Muvaffaqiyatli bo'lsa Hive keshga yozadi.
  static Future<Position?> getPosition() async {
    final fresh = await _fetchFresh();
    if (fresh != null) {
      await _saveToCache(fresh);
      return fresh;
    }
    // GPS fail bo'lsa keshdan qaytaradi (oxirgi ma'lum joylashuv)
    return _loadFromCache();
  }

  static Future<Position?> _fetchFresh() async {
    try {
      if (!await Geolocator.isLocationServiceEnabled()) return null;
      final p = await Geolocator.checkPermission();
      if (p == LocationPermission.denied || p == LocationPermission.deniedForever) {
        return null;
      }
      final last = await Geolocator.getLastKnownPosition();
      if (last != null) return last;
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.medium,
          timeLimit: Duration(seconds: 20),
        ),
      );
    } catch (_) {
      return null;
    }
  }

  static Future<void> _saveToCache(Position pos) async {
    try {
      final box = await Hive.openBox(_boxName);
      await box.putAll({
        _keyLat: pos.latitude,
        _keyLng: pos.longitude,
        _keyAccuracy: pos.accuracy,
        _keyTs: DateTime.now().millisecondsSinceEpoch,
      });
    } catch (_) {}
  }

  /// Hive keshdan oxirgi saqlangan pozitsiyani qaytaradi.
  /// 7 kundan eski bo'lsa ishlatilmaydi (eskirgan ma'lumot).
  static Future<Position?> _loadFromCache() async {
    try {
      final box = await Hive.openBox(_boxName);
      final lat = box.get(_keyLat) as double?;
      final lng = box.get(_keyLng) as double?;
      final accuracy = box.get(_keyAccuracy) as double? ?? 9999;
      final ts = box.get(_keyTs) as int? ?? 0;
      if (lat == null || lng == null) return null;

      final age = DateTime.now().millisecondsSinceEpoch - ts;
      if (age > const Duration(days: 7).inMilliseconds) return null;

      return Position(
        latitude: lat,
        longitude: lng,
        accuracy: accuracy,
        altitude: 0,
        altitudeAccuracy: 0,
        heading: 0,
        headingAccuracy: 0,
        speed: 0,
        speedAccuracy: 0,
        timestamp: DateTime.fromMillisecondsSinceEpoch(ts),
      );
    } catch (_) {
      return null;
    }
  }
}
