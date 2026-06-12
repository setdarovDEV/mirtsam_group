import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import 'l10n.dart';
import 'screens/player_screen.dart';
import 'screens/setup_screen.dart';
import 'services/device_service.dart';
import 'services/media_cache.dart';

final deviceService = DeviceService();
final mediaCache = MediaCache();

Future<void> applyOrientation(String orientation) =>
    SystemChrome.setPreferredOrientations(
      orientation == 'portrait'
          ? [DeviceOrientation.portraitUp, DeviceOrientation.portraitDown]
          : [DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight],
    );

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  await WakelockPlus.enable();

  await mediaCache.init(); // Hive ni ishga tushiradi — deviceService.load() undan oldin bo'lishi shart
  await deviceService.load();
  L10n.code = deviceService.locale;

  await applyOrientation(deviceService.orientation);

  runApp(const SignageApp());
}

class SignageApp extends StatelessWidget {
  const SignageApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Signage Panel',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark(useMaterial3: true).copyWith(
        scaffoldBackgroundColor: Colors.black,
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF6366F1), brightness: Brightness.dark),
      ),
      // Clamp system text scaling so huge accessibility fonts can't break
      // the kiosk layout on small screens (content stays readable on any device).
      builder: (context, child) {
        final mq = MediaQuery.of(context);
        return MediaQuery(
          data: mq.copyWith(
            textScaler: mq.textScaler.clamp(minScaleFactor: 0.85, maxScaleFactor: 1.3),
          ),
          child: child!,
        );
      },
      // Back button blocked globally: kiosk apps never navigate back out.
      home: ValueListenableBuilder<String>(
        valueListenable: L10n.notifier,
        builder: (_, __, ___) => PopScope(
          canPop: false,
          child: deviceService.isConfigured ? const PlayerScreen() : const SetupScreen(),
        ),
      ),
    );
  }
}
