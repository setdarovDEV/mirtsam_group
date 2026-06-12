import 'package:flutter/material.dart';

import '../l10n.dart';
import '../main.dart';
import '../services/location_service.dart';
import '../widgets/exit_guard.dart';
import 'player_screen.dart';

class SetupScreen extends StatefulWidget {
  const SetupScreen({super.key});

  @override
  State<SetupScreen> createState() => _SetupScreenState();
}

class _SetupScreenState extends State<SetupScreen> {
  // Mode: 'manual' or 'ip'
  String _mode = 'manual';

  // Manual mode — joriy manzil oldindan to'ldiriladi (sozlamadan kirilganda
  // foydalanuvchi nima saqlanganini ko'rib, tahrirlashi mumkin)
  final _manualController =
      TextEditingController(text: deviceService.serverUrl ?? 'http://');

  // IP mode
  final _ipController = TextEditingController();
  final _portController = TextEditingController(text: '8080');

  String? _error;
  bool _loading = false;

  String get _resolvedUrl {
    final ip = _ipController.text.trim();
    if (ip.isEmpty) return '';
    final port = _portController.text.trim();
    final p = (port.isEmpty || port == '80') ? '' : ':$port';
    return 'http://$ip$p';
  }

  String get _activeUrl =>
      _mode == 'manual' ? _manualController.text.trim() : _resolvedUrl;

  Future<void> _connect() async {
    final url = _activeUrl;
    if (url.isEmpty || url == 'http://') {
      setState(() => _error = _mode == 'ip'
          ? L10n.t('setup.ip.enter')
          : L10n.t('setup.error', {'e': 'URL bo\'sh'}));
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      // joylashuv ruxsatini shu interaktiv bosqichda so'raymiz —
      // kiosk rejimida keyin dialog chiqarib bo'lmaydi
      await LocationService.ensurePermission();
      await deviceService.saveServerUrl(url);
      await deviceService.register();
      if (!mounted) return;
      Navigator.of(context).pushReplacement(
          MaterialPageRoute(builder: (_) => const PlayerScreen()));
    } catch (e) {
      setState(() => _error = L10n.t('setup.error', {'e': '$e'}));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() {
    _manualController.dispose();
    _ipController.dispose();
    _portController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: ExitGuard(
        child: SafeArea(
          child: LayoutBuilder(
            builder: (context, constraints) {
              final narrow = constraints.maxWidth < 420;
              final cardPadding = narrow ? 20.0 : 32.0;
              return SingleChildScrollView(
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: constraints.maxHeight),
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 16),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 480),
                        child: Card(
                          color: const Color(0xFF111A2E),
                          margin: EdgeInsets.zero,
                          shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(24)),
                          child: Padding(
                            padding: EdgeInsets.all(cardPadding),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                Icon(Icons.connected_tv,
                                    size: narrow ? 44 : 56,
                                    color: const Color(0xFF818CF8)),
                                const SizedBox(height: 16),
                                Text(L10n.t('setup.title'),
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                        fontSize: narrow ? 19 : 22,
                                        fontWeight: FontWeight.w800)),
                                const SizedBox(height: 4),
                                Text(L10n.t('setup.subtitle'),
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                        color: Colors.white
                                            .withValues(alpha: 0.5))),
                                const SizedBox(height: 16),

                                // Language selector
                                SegmentedButton<String>(
                                  segments: L10n.supported
                                      .map((c) => ButtonSegment(
                                          value: c,
                                          label: Text(narrow
                                              ? c.toUpperCase()
                                              : L10n.labels[c]!)))
                                      .toList(),
                                  selected: {L10n.code},
                                  style: narrow
                                      ? const ButtonStyle(
                                          visualDensity: VisualDensity.compact)
                                      : null,
                                  onSelectionChanged: (sel) async {
                                    await deviceService.saveLocale(sel.first);
                                    L10n.code = sel.first;
                                    setState(() {});
                                  },
                                ),
                                const SizedBox(height: 16),

                                // Mode selector
                                SegmentedButton<String>(
                                  segments: [
                                    ButtonSegment(
                                      value: 'manual',
                                      icon: const Icon(Icons.edit, size: 16),
                                      label: Text(L10n.t('setup.mode.manual')),
                                    ),
                                    ButtonSegment(
                                      value: 'ip',
                                      icon: const Icon(Icons.lan, size: 16),
                                      label: Text(L10n.t('setup.mode.ip')),
                                    ),
                                  ],
                                  selected: {_mode},
                                  onSelectionChanged: (sel) =>
                                      setState(() => _mode = sel.first),
                                ),
                                const SizedBox(height: 16),

                                // Input fields
                                if (_mode == 'manual') ...[
                                  TextField(
                                    controller: _manualController,
                                    keyboardType: TextInputType.url,
                                    decoration: InputDecoration(
                                      hintText: 'http://192.168.1.10:8080',
                                      border: OutlineInputBorder(
                                          borderRadius:
                                              BorderRadius.circular(14)),
                                    ),
                                  ),
                                ] else ...[
                                  // IP input
                                  TextField(
                                    controller: _ipController,
                                    keyboardType: TextInputType.number,
                                    decoration: InputDecoration(
                                      labelText: 'IP',
                                      hintText: L10n.t('setup.ip.hint'),
                                      prefixText: 'http://',
                                      border: OutlineInputBorder(
                                          borderRadius:
                                              BorderRadius.circular(14)),
                                    ),
                                    onChanged: (_) => setState(() {}),
                                  ),
                                  const SizedBox(height: 10),
                                  // Port input
                                  TextField(
                                    controller: _portController,
                                    keyboardType: TextInputType.number,
                                    decoration: InputDecoration(
                                      labelText: L10n.t('setup.ip.port'),
                                      hintText: '8080',
                                      border: OutlineInputBorder(
                                          borderRadius:
                                              BorderRadius.circular(14)),
                                    ),
                                    onChanged: (_) => setState(() {}),
                                  ),
                                  // Show resolved URL
                                  if (_resolvedUrl.isNotEmpty) ...[
                                    const SizedBox(height: 10),
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                          horizontal: 14, vertical: 10),
                                      decoration: BoxDecoration(
                                        color: const Color(0xFF1E2D4A),
                                        borderRadius: BorderRadius.circular(10),
                                        border: Border.all(
                                            color: const Color(0xFF818CF8)
                                                .withValues(alpha: 0.4)),
                                      ),
                                      child: Row(
                                        children: [
                                          const Icon(Icons.link,
                                              size: 16,
                                              color: Color(0xFF818CF8)),
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: Text(
                                              L10n.t('setup.ip.resolved',
                                                  {'url': _resolvedUrl}),
                                              style: const TextStyle(
                                                color: Color(0xFF818CF8),
                                                fontSize: 13,
                                                fontFamily: 'monospace',
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ],

                                if (_error != null) ...[
                                  const SizedBox(height: 12),
                                  Text(_error!,
                                      style: const TextStyle(
                                          color: Colors.redAccent,
                                          fontSize: 12)),
                                ],
                                const SizedBox(height: 20),
                                FilledButton(
                                  onPressed: _loading ? null : _connect,
                                  style: FilledButton.styleFrom(
                                      padding: const EdgeInsets.symmetric(
                                          vertical: 16)),
                                  child: Text(_loading
                                      ? L10n.t('setup.connecting')
                                      : L10n.t('setup.connect')),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}
