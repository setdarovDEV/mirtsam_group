import 'dart:io';

import 'package:dio/dio.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:path_provider/path_provider.dart';

import '../models/playlist.dart' show PlaylistContent, PlaylistEntry, ZoneContent;

/// Offline media cache with an LRU eviction policy capped at [maxBytes].
///
/// Every playlist item is downloaded to local storage; playback always reads
/// from disk so a network drop never interrupts the screen. Eviction removes
/// least-recently-used files first until the cache fits the cap.
class MediaCache {
  static const int maxBytes = 5 * 1024 * 1024 * 1024; // 5 GB

  late final Directory _dir;
  late final Box _meta; // mediaId -> {path, size, lastUsed}
  final Dio _dio = Dio();
  // Deduplicates concurrent downloads of the same mediaId so only one
  // network request runs at a time; callers share the single result.
  final Map<String, Future<File?>> _inFlight = {};

  Future<void> init() async {
    await Hive.initFlutter();
    _meta = await Hive.openBox('media_cache');
    _dir = Directory('${(await getApplicationSupportDirectory()).path}/media');
    await _dir.create(recursive: true);
  }

  Future<Box> playlistBox() => Hive.openBox('playlist');

  Future<void> savePlaylist(PlaylistContent content) async {
    final box = await playlistBox();
    await box.put('current', content.toJson());
  }

  Future<PlaylistContent?> loadPlaylist() async {
    final box = await playlistBox();
    final raw = box.get('current');
    if (raw == null) return null;
    return PlaylistContent.fromJson(Map<String, dynamic>.from(raw as Map));
  }

  Future<void> saveZones(List<ZoneContent> zones) async {
    final box = await playlistBox();
    await box.put('zones', zones.map((z) => z.toJson()).toList());
  }

  Future<List<ZoneContent>> loadZones() async {
    final box = await playlistBox();
    final raw = box.get('zones');
    if (raw == null) return [];
    return (raw as List)
        .map((z) => ZoneContent.fromJson(Map<String, dynamic>.from(z as Map)))
        .toList();
  }

  Future<void> prefetchZones(List<ZoneContent> zones) async {
    for (final zone in zones) {
      for (final entry in zone.items) {
        await resolve(entry);
      }
    }
  }

  /// Returns local file for the entry, downloading if missing.
  Future<File?> resolve(PlaylistEntry entry) async {
    final cached = _meta.get(entry.mediaId);
    if (cached != null) {
      final f = File(cached['path'] as String);
      if (await f.exists()) {
        await _meta.put(entry.mediaId, {...Map<String, dynamic>.from(cached), 'lastUsed': DateTime.now().millisecondsSinceEpoch});
        return f;
      }
      await _meta.delete(entry.mediaId);
    }
    return _download(entry);
  }

  Future<File?> _download(PlaylistEntry entry) {
    return _inFlight.putIfAbsent(entry.mediaId, () async {
      final ext = entry.type == 'video' ? '.mp4' : '.img';
      final file = File('${_dir.path}/${entry.mediaId}$ext');
      try {
        await _dio.download(entry.url, file.path);
        final size = await file.length();
        await _meta.put(entry.mediaId, {
          'path': file.path,
          'size': size,
          'lastUsed': DateTime.now().millisecondsSinceEpoch,
        });
        await _evictIfNeeded();
        return file;
      } catch (_) {
        if (await file.exists()) await file.delete();
        return null;
      } finally {
        _inFlight.remove(entry.mediaId);
      }
    });
  }

  /// Prefetch the whole playlist so playback never waits on the network.
  Future<void> prefetch(PlaylistContent content) async {
    for (final entry in content.items) {
      await resolve(entry);
    }
  }

  Future<void> _evictIfNeeded() async {
    var total = 0;
    final entries = <MapEntry<dynamic, Map>>[];
    for (final key in _meta.keys) {
      final m = Map<String, dynamic>.from(_meta.get(key) as Map);
      total += m['size'] as int;
      entries.add(MapEntry(key, m));
    }
    if (total <= maxBytes) return;

    entries.sort((a, b) => (a.value['lastUsed'] as int).compareTo(b.value['lastUsed'] as int));
    for (final e in entries) {
      if (total <= maxBytes) break;
      final f = File(e.value['path'] as String);
      if (await f.exists()) await f.delete();
      total -= e.value['size'] as int;
      await _meta.delete(e.key);
    }
  }
}
