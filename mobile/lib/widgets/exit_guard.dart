import 'dart:async';
import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../l10n.dart';
import '../main.dart' show deviceService;
import '../screens/setup_screen.dart';

/// Kiosk exit gate: invisible top-left corner zone. 5 taps within 2s opens a
/// password dialog; the correct password either unpins the task and closes
/// the app, or opens the Setup screen (to change the server URL without
/// reinstalling). 3 wrong attempts lock the dialog for 30 seconds.
class ExitGuard extends StatefulWidget {
  final Widget child;

  const ExitGuard({super.key, required this.child});

  @override
  State<ExitGuard> createState() => _ExitGuardState();
}

class _ExitGuardState extends State<ExitGuard> {
  static const _channel = MethodChannel('signage/kiosk');

  // Server hali parol yubormagan bo'lsa (birinchi o'rnatish, offline) — "0000".
  static final _defaultHash = sha256.convert(utf8.encode('0000')).toString();

  int _tapCount = 0;
  Timer? _tapResetTimer;
  int _failedAttempts = 0;
  DateTime? _lockedUntil;

  void _cornerTap() {
    _tapCount++;
    _tapResetTimer?.cancel();
    _tapResetTimer = Timer(const Duration(seconds: 2), () => _tapCount = 0);
    if (_tapCount >= 5) {
      _tapCount = 0;
      _showExitDialog();
    }
  }

  Future<void> _showExitDialog() async {
    if (_lockedUntil != null && DateTime.now().isBefore(_lockedUntil!)) {
      final left = _lockedUntil!.difference(DateTime.now()).inSeconds;
      _toast(L10n.t('exit.wait', {'s': '$left'}));
      return;
    }
    final controller = TextEditingController();
    final action = await showDialog<String>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        title: Text(L10n.t('exit.title')),
        content: TextField(
          controller: controller,
          obscureText: true,
          autofocus: true,
          keyboardType: TextInputType.number,
          decoration: InputDecoration(hintText: L10n.t('exit.hint')),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, null),
              child: Text(L10n.t('exit.cancel'))),
          OutlinedButton(
              onPressed: () => Navigator.pop(ctx, 'setup'),
              child: Text(L10n.t('exit.settings'))),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, 'exit'),
              child: Text(L10n.t('exit.exit'))),
        ],
      ),
    );
    if (action == null) return;

    final hash = sha256.convert(utf8.encode(controller.text)).toString();
    if (hash == (deviceService.kioskPasswordHash ?? _defaultHash)) {
      _failedAttempts = 0;
      if (action == 'setup') {
        if (!mounted) return;
        // Server manzilini almashtirish — qurilmani qayta o'rnatish shart emas;
        // device_id saqlanadi, panel adminda o'sha-o'sha qoladi.
        Navigator.of(context).pushReplacement(
            MaterialPageRoute(builder: (_) => const SetupScreen()));
      } else {
        await _exitApp();
      }
    } else {
      _failedAttempts++;
      if (_failedAttempts >= 3) {
        _lockedUntil = DateTime.now().add(const Duration(seconds: 30));
        _failedAttempts = 0;
        _toast(L10n.t('exit.blocked'));
      } else {
        _toast(L10n.t('exit.wrong'));
      }
    }
  }

  /// Lock task (ekran qadash) yoqilgan bo'lsa avval uni yechish shart —
  /// aks holda SystemNavigator.pop() qadalgan ekrandan chiqara olmaydi.
  Future<void> _exitApp() async {
    try {
      await _channel.invokeMethod('exitKiosk');
    } catch (_) {
      await SystemNavigator.pop();
    }
  }

  void _toast(String msg) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(msg), duration: const Duration(seconds: 2)),
    );
  }

  @override
  void dispose() {
    _tapResetTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final insets = MediaQuery.paddingOf(context);
    return Stack(
      children: [
        widget.child,
        Positioned(
          top: 0,
          left: 0,
          child: GestureDetector(
            onTap: _cornerTap,
            behavior: HitTestBehavior.opaque,
            child: SizedBox(width: 90 + insets.left, height: 90 + insets.top),
          ),
        ),
      ],
    );
  }
}
