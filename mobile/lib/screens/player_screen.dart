import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:restart_app/restart_app.dart';
import 'package:screen_brightness/screen_brightness.dart';
import 'package:video_player/video_player.dart';
import 'package:volume_controller/volume_controller.dart';

import '../l10n.dart';
import '../main.dart' show deviceService, mediaCache, applyOrientation;
import '../models/playlist.dart';
import '../services/location_service.dart';
import '../services/socket_service.dart';
import '../widgets/exit_guard.dart';

class PlayerScreen extends StatefulWidget {
  const PlayerScreen({super.key});

  @override
  State<PlayerScreen> createState() => _PlayerScreenState();
}

class _PlayerScreenState extends State<PlayerScreen>
    with WidgetsBindingObserver {
  SocketService? _socket;
  PlaylistContent? _playlist;
  PlaylistContent? _pendingPlaylist;
  List<ZoneContent> _zones = [];
  int _index = 0;
  File? _currentFile;
  VideoPlayerController? _video;
  Timer? _imageTimer;
  Timer? _locationTimer;
  bool _connected = false;
  double _volume = 1.0;

  bool _locationSent = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    VolumeController().showSystemUI = false;
    _boot();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      if (deviceService.deviceSecret == null) {
        // Secret yo'q bo'lsa (secure storage xatosi) — tiklanishni boshlaydi
        unawaited(_recoverSecret());
      } else {
        // Uzilgan bo'lsa darhol ulaydi; "ulangan" ko'rinsa-da server jim
        // bo'lsa (yarim ochiq soket) majburan qayta ulaydi
        _socket?.nudge();
      }
    }
  }

  Future<void> _boot() async {
    final cachedZones = await mediaCache.loadZones();
    final cached = await mediaCache.loadPlaylist();

    if (cachedZones.isNotEmpty) {
      setState(() => _zones = cachedZones);
    } else if (cached != null && cached.items.isNotEmpty) {
      _playlist = cached;
      _playCurrent();
    }

    _socket = SocketService(
      device: deviceService,
      onEvent: _handleEvent,
      onConnectionChange: (c) {
        setState(() => _connected = c);
        if (c) {
          _sendLocationOnce();
        } else {
          // Uzilganda timer to'xtatiladi, qayta ulanganda darhol yangi GPS yuboriladi
          _locationTimer?.cancel();
          _locationTimer = null;
          _locationSent = false;
        }
      },
    );
    _socket!.connect();

    // Secure storage xatosi tufayli secret yo'q bo'lsa — fonda tiklanadi
    if (deviceService.deviceSecret == null) {
      unawaited(_recoverSecret());
    }
  }

  /// deviceSecret yo'qolgan bo'lsa (Android Keystore xatosi) server bilan
  /// qayta autentifikatsiya qilib uni tiklaydi. Tarmoq yo'q bo'lsa har 15s urinadi.
  Future<void> _recoverSecret() async {
    while (mounted && deviceService.deviceSecret == null) {
      try {
        await deviceService.reAuth();
        if (mounted) _socket?.reconnectNow();
        return;
      } catch (_) {
        await Future.delayed(const Duration(seconds: 15));
      }
    }
  }

  /// Aniq joylashuvni (GPS/Wi-Fi) serverga yuboradi.
  /// Ulanish tiklanganda bir marta darhol, keyin har 5 daqiqada yangilaydi.
  Future<void> _sendLocationOnce() async {
    if (_locationSent) return;
    _locationSent = true;
    await _sendLocation();
    // Har 5 daqiqada joylashuvni yangilab turadi (qurilma ko'chirilsa seziladi)
    _locationTimer?.cancel();
    _locationTimer = Timer.periodic(const Duration(minutes: 5), (_) {
      if (_connected) _sendLocation();
    });
  }

  Future<void> _sendLocation() async {
    final pos = await LocationService.getPosition();
    if (pos == null) return;
    _socket?.send('LOCATION', {
      'lat': pos.latitude,
      'lng': pos.longitude,
      'accuracy': pos.accuracy,
    });
  }

  void _handleEvent(String event, Map<String, dynamic> payload) async {
    switch (event) {
      case 'CONTENT_UPDATE':
        final o = payload['orientation'] as String?;
        if (o != null && o != deviceService.orientation) {
          await deviceService.saveOrientation(o);
          await applyOrientation(o);
        }

        final rawZones = (payload['zones'] as List?) ?? [];
        final newZones = rawZones
            .map((z) =>
                ZoneContent.fromJson(Map<String, dynamic>.from(z as Map)))
            .where((z) => z.items.isNotEmpty)
            .toList();

        if (newZones.isNotEmpty) {
          await mediaCache.saveZones(newZones);
          unawaited(mediaCache.prefetchZones(newZones));
          setState(() => _zones = newZones);
        } else {
          await mediaCache.saveZones([]);
          final content = PlaylistContent.fromJson(payload);
          await mediaCache.savePlaylist(content);
          unawaited(mediaCache.prefetch(content));
          final wasZone = _zones.isNotEmpty;
          if (wasZone || _playlist == null || _playlist!.items.isEmpty) {
            setState(() {
              _zones = [];
              _playlist = content;
              _index = 0;
            });
            _playCurrent();
          } else {
            setState(() => _zones = []);
            _pendingPlaylist = content;
          }
        }

      case 'ORIENTATION':
        final o = payload['orientation'] as String? ?? 'landscape';
        await deviceService.saveOrientation(o);
        await applyOrientation(o);

      case 'COMMAND':
        _handleCommand(payload['action'] as String? ?? '');

      case 'VOLUME':
        final level = ((payload['level'] as num?) ?? 100) / 100.0;
        setState(() => _volume = level);
        _video?.setVolume(_volume);
        try {
          VolumeController().setVolume(level);
        } catch (_) {}

      case 'BRIGHTNESS':
        final level = ((payload['level'] as num?) ?? 100) / 100.0;
        try {
          await ScreenBrightness().setScreenBrightness(level.clamp(0.0, 1.0));
        } catch (_) {}

      case 'KIOSK_PASSWORD':
        await deviceService.updateKioskHash(payload['hash'] as String? ?? '');
    }
  }

  void _handleCommand(String action) {
    switch (action) {
      case 'refresh':
        _index = 0;
        if (_zones.isEmpty) _playCurrent();
      case 'reboot':
        Restart.restartApp();
      case 'sleep':
        setState(() {
          _playlist = null;
          _zones = [];
        });
        _stopMedia();
      case 'deactivated':
        setState(() {
          _playlist = null;
          _zones = [];
        });
        _stopMedia();
    }
  }

  Future<void> _playCurrent() async {
    _stopMedia();
    final pl = _playlist;
    if (pl == null || pl.items.isEmpty) {
      setState(() {});
      return;
    }
    final entry = pl.items[_index % pl.items.length];
    final file = await mediaCache.resolve(entry);
    if (file == null) {
      _socket?.reportError(
          'MEDIA_DOWNLOAD', 'Yuklab bo\'lmadi: ${entry.mediaId}');
      _advance();
      return;
    }

    setState(() => _currentFile = file);
    _socket?.reportMediaStarted(entry.mediaId);

    if (entry.type == 'video') {
      final controller = VideoPlayerController.file(file);
      _video = controller;
      try {
        await controller.initialize();
        controller.setVolume(_volume);
        await controller.play();
        setState(() {});
        controller.addListener(() {
          if (controller.value.position >= controller.value.duration &&
              !controller.value.isPlaying &&
              controller.value.isInitialized) {
            _advance();
          }
        });
      } catch (e) {
        _socket?.reportError('VIDEO_PLAYBACK', e.toString());
        _advance();
      }
    } else {
      final seconds = (entry.duration ?? 10).clamp(1, 3600).toInt();
      _imageTimer = Timer(Duration(seconds: seconds), _advance);
    }
  }

  void _advance() {
    final pl = _playlist;
    if (pl == null) return;

    if (_pendingPlaylist != null) {
      _playlist = _pendingPlaylist;
      _pendingPlaylist = null;
      _index = 0;
      _playCurrent();
      return;
    }
    final next = _index + 1;
    if (next >= pl.items.length && !pl.loop) {
      _index = 0;
      _stopMedia();
      setState(() {});
      return;
    }
    _index = next % pl.items.length;
    _playCurrent();
  }

  void _stopMedia() {
    _imageTimer?.cancel();
    _video?.dispose();
    _video = null;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _stopMedia();
    _locationTimer?.cancel();
    _socket?.dispose();
    ScreenBrightness().resetScreenBrightness().catchError((_) {});
    super.dispose();
  }

  double get _uiScale =>
      (MediaQuery.sizeOf(context).shortestSide / 600).clamp(0.85, 2.0);

  @override
  Widget build(BuildContext context) {
    final pl = _playlist;
    final entry = (pl != null && pl.items.isNotEmpty)
        ? pl.items[_index % pl.items.length]
        : null;
    final insets = MediaQuery.paddingOf(context);
    final ui = _uiScale;
    final size = MediaQuery.sizeOf(context);

    return Scaffold(
      backgroundColor: Colors.black,
      body: ExitGuard(
        child: Stack(
          children: [
            if (_zones.isNotEmpty)
              Positioned.fill(child: _buildZoneLayout(size))
            else
              Positioned.fill(child: _buildMedia(entry)),
            if (!_connected)
              Positioned(
                top: insets.top + 12,
                right: insets.right + 12,
                child: Container(
                  padding: EdgeInsets.symmetric(
                      horizontal: 10 * ui, vertical: 5 * ui),
                  decoration: BoxDecoration(
                    color: Colors.black54,
                    borderRadius: BorderRadius.circular(20 * ui),
                  ),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Icon(Icons.wifi_off,
                        size: 13 * ui, color: Colors.orangeAccent),
                    SizedBox(width: 5 * ui),
                    Text(L10n.t('player.offline'),
                        style: TextStyle(
                            fontSize: 11 * ui, color: Colors.orangeAccent)),
                  ]),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildZoneLayout(Size size) {
    return Stack(
      children: _zones
          .map((z) => Positioned(
                left: size.width * z.x / 100,
                top: size.height * z.y / 100,
                width: size.width * z.width / 100,
                height: size.height * z.height / 100,
                child: _ZonePlayerWidget(
                  key: ValueKey(z.id),
                  zone: z,
                  volume: _volume,
                  onError: _socket?.reportError,
                ),
              ))
          .toList(),
    );
  }

  Widget _buildMedia(PlaylistEntry? entry) {
    if (entry == null || _currentFile == null) {
      final ui = _uiScale;
      return Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.connected_tv,
              size: 64 * ui, color: const Color(0xFF283655)),
          SizedBox(height: 12 * ui),
          Text(L10n.t('player.waiting'),
              style:
                  TextStyle(fontSize: 14 * ui, color: const Color(0xFF475569))),
        ]),
      );
    }
    final Widget media;
    if (entry.type == 'video') {
      media = (_video != null && _video!.value.isInitialized)
          ? FittedBox(
              fit: BoxFit.contain,
              child: SizedBox(
                width: _video!.value.size.width,
                height: _video!.value.size.height,
                child: VideoPlayer(_video!),
              ),
            )
          : const SizedBox.shrink();
    } else {
      media = Image.file(_currentFile!,
          fit: BoxFit.contain, width: double.infinity, height: double.infinity);
    }

    if (entry.transition == 'none') return media;
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 500),
      transitionBuilder: (child, animation) {
        if (entry.transition == 'slide') {
          return SlideTransition(
            position: Tween(begin: const Offset(1, 0), end: Offset.zero)
                .animate(animation),
            child: child,
          );
        }
        return FadeTransition(opacity: animation, child: child);
      },
      child: KeyedSubtree(key: ValueKey(entry.id), child: media),
    );
  }
}

// ---------------------------------------------------------------------------
// Independent zone player widget — each zone plays its own playlist
// ---------------------------------------------------------------------------

class _ZonePlayerWidget extends StatefulWidget {
  final ZoneContent zone;
  final double volume;
  final void Function(String code, String msg)? onError;

  const _ZonePlayerWidget({
    super.key,
    required this.zone,
    required this.volume,
    this.onError,
  });

  @override
  State<_ZonePlayerWidget> createState() => _ZonePlayerWidgetState();
}

class _ZonePlayerWidgetState extends State<_ZonePlayerWidget> {
  int _index = 0;
  File? _currentFile;
  VideoPlayerController? _video;
  Timer? _imageTimer;

  @override
  void initState() {
    super.initState();
    if (widget.zone.items.isNotEmpty) _playCurrent();
  }

  @override
  void didUpdateWidget(_ZonePlayerWidget old) {
    super.didUpdateWidget(old);
    if (old.volume != widget.volume) {
      _video?.setVolume(widget.volume);
    }
    if (!_itemsEqual(old.zone.items, widget.zone.items)) {
      _index = 0;
      _playCurrent();
    }
  }

  bool _itemsEqual(List<PlaylistEntry> a, List<PlaylistEntry> b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i].id != b[i].id) return false;
    }
    return true;
  }

  Future<void> _playCurrent() async {
    _stopMedia();
    final items = widget.zone.items;
    if (items.isEmpty) {
      setState(() => _currentFile = null);
      return;
    }
    final entry = items[_index % items.length];
    final file = await mediaCache.resolve(entry);
    if (!mounted) return;
    if (file == null) {
      widget.onError
          ?.call('MEDIA_DOWNLOAD', 'Zone media failed: ${entry.mediaId}');
      _advance();
      return;
    }
    setState(() => _currentFile = file);

    if (entry.type == 'video') {
      final controller = VideoPlayerController.file(file);
      _video = controller;
      try {
        await controller.initialize();
        controller.setVolume(widget.volume);
        await controller.play();
        if (!mounted) return;
        setState(() {});
        controller.addListener(() {
          if (controller.value.position >= controller.value.duration &&
              !controller.value.isPlaying &&
              controller.value.isInitialized) {
            _advance();
          }
        });
      } catch (e) {
        widget.onError?.call('VIDEO_PLAYBACK', e.toString());
        _advance();
      }
    } else {
      final seconds = (entry.duration ?? 10).clamp(1, 3600).toInt();
      _imageTimer = Timer(Duration(seconds: seconds), _advance);
    }
  }

  void _advance() {
    final items = widget.zone.items;
    if (items.isEmpty) return;
    final next = _index + 1;
    if (next >= items.length && !widget.zone.loop) {
      _stopMedia();
      setState(() => _currentFile = null);
      return;
    }
    _index = next % items.length;
    _playCurrent();
  }

  void _stopMedia() {
    _imageTimer?.cancel();
    _video?.dispose();
    _video = null;
  }

  @override
  void dispose() {
    _stopMedia();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final items = widget.zone.items;
    final entry = items.isNotEmpty ? items[_index % items.length] : null;

    if (entry == null || _currentFile == null) {
      return const ColoredBox(color: Colors.black);
    }

    Widget media;
    if (entry.type == 'video') {
      media = (_video != null && _video!.value.isInitialized)
          ? FittedBox(
              fit: BoxFit.contain,
              child: SizedBox(
                width: _video!.value.size.width,
                height: _video!.value.size.height,
                child: VideoPlayer(_video!),
              ),
            )
          : const SizedBox.shrink();
    } else {
      media = Image.file(
        _currentFile!,
        fit: BoxFit.cover,
        width: double.infinity,
        height: double.infinity,
      );
    }

    if (entry.transition == 'none') return media;
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 500),
      transitionBuilder: (child, animation) {
        if (entry.transition == 'slide') {
          return SlideTransition(
            position: Tween(begin: const Offset(1, 0), end: Offset.zero)
                .animate(animation),
            child: child,
          );
        }
        return FadeTransition(opacity: animation, child: child);
      },
      child: KeyedSubtree(key: ValueKey(entry.id), child: media),
    );
  }
}
