import 'package:flutter/foundation.dart';

/// Lightweight i18n for the kiosk app (uz / ru / en).
/// The locale is chosen on the setup screen and persisted by DeviceService;
/// [L10n.notifier] lets widgets rebuild when it changes.
class L10n {
  static final ValueNotifier<String> notifier = ValueNotifier('uz');

  static String get code => notifier.value;
  static set code(String v) => notifier.value = _t.containsKey(v) ? v : 'uz';

  static String t(String key, [Map<String, String>? args]) {
    var s = _t[code]?[key] ?? _t['uz']![key] ?? key;
    args?.forEach((k, v) => s = s.replaceAll('{$k}', v));
    return s;
  }

  static const supported = ['uz', 'ru', 'en'];
  static const labels = {'uz': "O'zbekcha", 'ru': 'Русский', 'en': 'English'};

  static const Map<String, Map<String, String>> _t = {
    'uz': {
      'setup.title': 'Digital Signage Panel',
      'setup.subtitle': 'Server manzilini kiriting',
      'setup.connect': 'Ulash',
      'setup.connecting': 'Ulanmoqda...',
      'setup.error': 'Ulanib bo\'lmadi: {e}',
      'setup.language': 'Til',
      'setup.mode.manual': 'Qo\'lda',
      'setup.mode.ip': 'IP orqali',
      'setup.ip.hint': '192.168.1.10',
      'setup.ip.port': 'Port (ixtiyoriy)',
      'setup.ip.resolved': 'Manzil: {url}',
      'setup.ip.enter': 'IP manzilni kiriting',
      'player.waiting': 'Kontent kutilmoqda...',
      'player.offline': 'Offline',
      'exit.title': 'Admin parol',
      'exit.hint': 'Parolni kiriting',
      'exit.cancel': 'Bekor',
      'exit.confirm': 'Tasdiqlash',
      'exit.settings': 'Sozlash',
      'exit.exit': 'Chiqish',
      'exit.wrong': 'Parol noto\'g\'ri',
      'exit.blocked': '3 marta xato. 30 soniya bloklandi.',
      'exit.wait': 'Bloklangan. {s} soniya kuting.',
    },
    'ru': {
      'setup.title': 'Digital Signage Panel',
      'setup.subtitle': 'Введите адрес сервера',
      'setup.connect': 'Подключить',
      'setup.connecting': 'Подключение...',
      'setup.error': 'Не удалось подключиться: {e}',
      'setup.language': 'Язык',
      'setup.mode.manual': 'Вручную',
      'setup.mode.ip': 'По IP',
      'setup.ip.hint': '192.168.1.10',
      'setup.ip.port': 'Порт (необязательно)',
      'setup.ip.resolved': 'Адрес: {url}',
      'setup.ip.enter': 'Введите IP адрес',
      'player.waiting': 'Ожидание контента...',
      'player.offline': 'Офлайн',
      'exit.title': 'Пароль администратора',
      'exit.hint': 'Введите пароль',
      'exit.cancel': 'Отмена',
      'exit.confirm': 'Подтвердить',
      'exit.settings': 'Настройки',
      'exit.exit': 'Выход',
      'exit.wrong': 'Неверный пароль',
      'exit.blocked': '3 ошибки. Блокировка на 30 секунд.',
      'exit.wait': 'Заблокировано. Подождите {s} секунд.',
    },
    'en': {
      'setup.title': 'Digital Signage Panel',
      'setup.subtitle': 'Enter the server address',
      'setup.connect': 'Connect',
      'setup.connecting': 'Connecting...',
      'setup.error': 'Connection failed: {e}',
      'setup.language': 'Language',
      'setup.mode.manual': 'Manual',
      'setup.mode.ip': 'By IP',
      'setup.ip.hint': '192.168.1.10',
      'setup.ip.port': 'Port (optional)',
      'setup.ip.resolved': 'Address: {url}',
      'setup.ip.enter': 'Enter IP address',
      'player.waiting': 'Waiting for content...',
      'player.offline': 'Offline',
      'exit.title': 'Admin password',
      'exit.hint': 'Enter password',
      'exit.cancel': 'Cancel',
      'exit.confirm': 'Confirm',
      'exit.settings': 'Settings',
      'exit.exit': 'Exit',
      'exit.wrong': 'Wrong password',
      'exit.blocked': '3 failed attempts. Locked for 30 seconds.',
      'exit.wait': 'Locked. Wait {s} seconds.',
    },
  };
}
